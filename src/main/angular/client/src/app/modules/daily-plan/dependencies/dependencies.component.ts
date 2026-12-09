import {
  Component,
  SimpleChanges,
  Input,
  ViewChild,
  ElementRef,
  Output,
  EventEmitter,
  ChangeDetectorRef,
  inject
} from '@angular/core';
import {NzModalRef, NzModalService} from "ng-zorro-antd/modal";
import {CoreService} from "../../../services/core.service";
import {NzTreeNodeOptions} from 'ng-zorro-antd/tree';
import {forkJoin, Observable, of, Subject, Subscription} from 'rxjs';
import {DataService} from '../../../services/data.service';
import {NzDrawerComponent} from "ng-zorro-antd/drawer";
import {WorkflowService} from "../../../services/workflow.service";
import {OrderPipe} from "../../../pipes/core.pipe";
import {Data} from "@angular/router";
import {PostModalComponent} from '../../resource/board/board.component';
import {CommentModalComponent} from 'src/app/components/comment-modal/comment.component';
import {ConfirmModalComponent} from 'src/app/components/comfirm-modal/confirm.component';
import {catchError, debounceTime, map, switchMap, takeUntil} from "rxjs/operators";
import {TranslateService} from "@ngx-translate/core";
import {InventoryObject} from "../../../models/enums";
import {computePathTiming, PathTiming, planForTarget, TargetPlan, WorkflowDurations, WorkflowFacts} from '../dependencies-timeline/critical-path-timing';
import {TimelineRow} from '../dependencies-timeline/timeline-list.component';
import {
  BoardState,
  boardValueFor,
  buildDependencyGraph,
  checkConditions,
  exprHasOr,
  NoticeExpr,
  Tri,
  computeLevels,
  DepEdge,
  DepGraph,
  DepGroup,
  DepNode,
  DepState,
  traverse,
  boardCounts,
  boardStateOf,
  dayBoardState,
  groupBoards,
  PlanOrder,
  boardValue,
  nameOf
} from './dependency-graph.model';
import {
  CriticalPathGraphBoard,
  CriticalPathGraphData,
  CriticalPathGraphLink,
  CriticalPathGraphWorkflow
} from './critical-path-graph/critical-path-graph.component';

declare const $: any;

/** One row of an opened chain. */
export interface DependencyStep {
  kind: 'step';
  node: DepNode;
  /** stage in the chain (1 = start); shown only on the first workflow of a stage */
  stage: number;
  showStage: boolean;
  /** 1 when the workflow is one of several receivers of the same notice */
  indent: number;
  posts: string[];
  /**
   * from = null: no workflow posts this notice in this Plan.
   * optional = true: the notice is one of several alternatives (||) and is not needed for the condition.
   */
  waits: { board: string; from: string | null; kind: string; boardState: BoardState; fromState: DepState; unmatched: boolean; optional: boolean;
    /** first line of a board without posted notice in this Critical Path: offers the "Post Notice" checkbox */
    canPost?: boolean }[];
  /**
   * conditions with alternatives (||), as tokens for display, e.g. A or (B and C); built when the
   * step is rendered (see stepConditions), null until then
   */
  conditions: ConditionToken[][] | null;
  blocked: boolean;
}

/** One part of a displayed notice condition. */
export type ConditionToken =
  { t: 'board'; name: string; value: Tri } | { t: 'op'; op: 'and' | 'or' } | { t: 'paren'; v: '(' | ')' }
  | { t: 'more'; count: number };

/** Why a workflow cannot complete, and all posting workflows and notices responsible for it. */
interface BlockCause {
  type: BlockType;
  blocker: string | null;
  board: string;
  posters: Set<string>;
  boards: Set<string>;
}

export interface DependencyStepHeader {
  kind: 'header';
  count: number;
  boards: string[];
}

export interface DependencyStepNote {
  kind: 'note';
  blockType: BlockType;
  /** true: the orders are only planned and will wait; false: an order already waits */
  later: boolean;
  /** workflow without order (noOrder) */
  blocker: string | null;
  /** notice that nobody posts (noPoster) */
  board: string | null;
  /** every workflow blocked by the same cause, in chain order */
  blocked: string[];
  /** blocked workflows whose own order is also FAILED, SUSPENDED or BROKEN */
  critical: { path: string; state: string }[];
  /** the posting workflow (blocker) has an order, but it is FAILED, SUSPENDED or BROKEN */
  blockerState: string | null;
  /** workflows after the blocked ones that keep waiting too */
  downstream: number;
}

export interface DependencyStepFold {
  kind: 'fold';
  key: string;
  count: number;
  from: number;
  to: number;
  first: string;
  last: string;
  state: DepState;
}

export type DependencyChainRow = DependencyStep | DependencyStepHeader | DependencyStepNote | DependencyStepFold;

/**
 * Why a Critical Path cannot complete:
 * - noOrder: a workflow waits for a notice whose posting workflow has no order in this Plan (or a failed order)
 * - noPoster: a workflow waits for a notice that no workflow posts in this Plan
 */
export type BlockType = 'noOrder' | 'noPoster';

/** Health of a Critical Path, most urgent first. */
export type PathHealth = 'intervention' | 'waiting' | 'ok' | 'success' | 'inactive';

export interface PathStatus {
  health: PathHealth;
  key: string;
  params: any;
  blockType: BlockType | null;
}

/**
 * Severity of a Critical Path (Status column, chip groups, list order). The keys stay technical;
 * the texts are Intervention, Attention, Routine and Success.
 */
export type Severity = 'problem' | 'attention' | 'normal' | 'success';
const SEVERITIES: Severity[] = ['problem', 'attention', 'normal', 'success'];

/** Order history of a workflow on the Plan day (orders/history). */
interface HistoryOfDay {
  /** first successfully completed order of the day (earliest planned start); null if none */
  done: { planned: number | null; start: number | null; end: number | null } | null;
  /** start time of orders of the day that have not finished yet (history state INCOMPLETE), by order ID */
  started: Map<string, number>;
}

/** Presentation data of a Critical Path, built from the current response only when needed. */
interface GroupView {
  order: DepNode[];
  /**
   * rows of the step list; built when the Critical Path is opened (null until then). The analysis
   * (order, levels, blocked and missing workflows) is needed for every path, the rows only for opened ones.
   */
  rows: DependencyChainRow[] | null;
  /** workflows blocked by the same cause, in step order */
  blockedNodes: DepNode[];
  /** rows up to the current step limit (cached, so change detection gets the same array) */
  shownRows?: DependencyChainRow[];
  shownLimit?: number;
  /** number of step rows */
  stepCount?: number;
  /** number of step rows in shownRows */
  shownSteps?: number;
  blockedStage: number;
  /** stage of the workflow without order (issue: name the missing workflow with its own step) */
  blockerStage: number;
  blockType: BlockType | null;
  /** the blocked workflow's orders have not reached the notice instruction yet */
  blockLater: boolean;
  blocker: string | null;
  blockerBoard: string | null;
  /** first blocked workflow */
  blockedName: string | null;
  /** all workflows blocked by the same cause */
  blockedNames: Set<string>;
  stripParts?: { state: string; count: number }[];
  /** step level per workflow (0 = step 1) */
  levels: Map<string, number>;
  /**
   * workflows without order that the path needs: they post a notice that an ordered workflow
   * requires (taking && / || into account), or they receive a notice from a workflow with orders
   */
  neededMissing: Set<string>;
  graph?: CriticalPathGraphData;
}

const VIEW_MODE_KEY = 'dailyPlanDependenciesView';

/**
 * Steps rendered at once when a Critical Path is opened; more are added on request. Rendering every
 * step of a very large Critical Path (thousands of rows with icons and tooltips, ~100,000 DOM
 * elements) blocks the browser for seconds, while building the step list itself takes milliseconds.
 */
const STEP_PAGE = 50;
/**
 * "Show all" and a search match far down the list add the remaining steps in portions of this size, one
 * portion per browser task: rendering thousands of steps at once froze the tab (Gitesh, JOC-2342: 3,000
 * workflows in one step). The browser stays responsive and paints between the portions.
 */
const RENDER_CHUNK = 50;
/**
 * minimum time between two reloads caused by events: both views are updated in cycles of 30 s (Andreas;
 * the Dependencies view used 10 s before)
 */
const EVENT_RELOAD_MS = {dependencies: 30000, timeline: 30000};
/**
 * reloads after "Modify start times": the Daily Plan replaces the modified Orders asynchronously (new IDs,
 * submitted to the Controller again), so the reload directly after the response still saw the old Orders
 * and the next event reload came 30 s later (Andreas: modified Orders visible after a page reload only)
 */
const MODIFY_RELOAD_MS = [3000, 10000];
/** events come in bursts: wait this long after the first one before reloading */
const EVENT_SETTLE_MS = 2000;
/**
 * JOC-2343: time consumption statistics are calculated by the server on the fly from the order history;
 * they change slowly, so they are cached for 10 minutes per Plan day (not requested on every event).
 */
const TIME_CONSUMPTION_TTL = 10 * 60000;
/** linear runs longer than this are folded; the first and last FOLD_KEEP steps stay visible */
const FOLD_MIN_LENGTH = 8;
const FOLD_KEEP = 2;
/** above this many workflows the progress strip shows one proportional part per state */
const STRIP_SEGMENT_LIMIT = 60;
/** order of the parts in a compact progress strip */
/** Colour classes in the progress strip, most urgent first (JOC's order-state colours). */
const STRIP_STATES = ['failed', 'broken', 'suspended', 'blocked', 'missing', 'prompting', 'waiting',
  'running', 'inprogress', 'pending', 'scheduled', 'completed', 'unknown'];

/** Severity "Intervention": the order needs a state change (shown as "Order State Change Required"). */
const CHANGE_STATES = ['FAILED', 'BROKEN', 'SUSPENDED', 'BLOCKED'];

/** Severity "Attention": no intervention needed yet. All other states are "Routine". */
const ATTENTION_STATES = ['WAITING', 'PROMPTING'];

/** Order states as in the Workflows view: finished and cancelled orders are "Completed". */
function normalizeOrderState(st: string | null): string {
  switch (st) {
    case 'FINISHED':
    case 'CANCELLED':
      return 'COMPLETED';
    case 'PLANNED':
      return 'SCHEDULED';
    case 'PENDING': case 'SCHEDULED': case 'INPROGRESS': case 'RUNNING': case 'SUSPENDED': case 'PROMPTING':
    case 'WAITING': case 'BLOCKED': case 'FAILED': case 'BROKEN':
      return st;
    default:
      return 'UNKNOWN';
  }
}

/** Order of the summary chips: state changes, missing orders, then the other order states. */
const CATEGORY_RANK = ['change:FAILED', 'change:BROKEN', 'change:SUSPENDED', 'change:BLOCKED', 'missing',
  'state:PROMPTING', 'state:WAITING', 'state:RUNNING', 'state:INPROGRESS', 'state:PENDING', 'state:SCHEDULED',
  'state:COMPLETED', 'state:UNKNOWN', 'success'];

/**
 * Category of a Critical Path, from the first order (earliest scheduled) of the first workflow in step 1:
 * missing = that workflow has no order; change = its order needs a state change; state = any other state.
 */
export interface PathCategory {
  key: string;
  kind: 'missing' | 'change' | 'state' | 'success';
  /** order state in lower case, e.g. 'suspended'; null for missing, 'completed' for success */
  state: string | null;
}

/** One summary chip: a category and the number of Critical Paths in it. */
export interface CategoryChip {
  cat: PathCategory;
  count: number;
}

/** Text with object names as separate parts, so that names get their icon and highlighting. */
export type RichPart = { t: 'text'; v: string } | { t: 'wf'; v: string; path: string } | { t: 'board'; v: string; name: string };

@Component({
  standalone: false,
  selector: 'app-dependencies',
  templateUrl: './dependencies.component.html',
  styleUrl: './dependencies.component.scss',
})
export class DependenciesComponent {
  @Input() parentLoaded: boolean = false;
  @Input() schedulerId: any;
  @Input() preferences: any;
  @Input() permission: any;
  @Input() isToggle: any;
  /**
   * JOC-2343: 'timeline' shows the same Critical Paths (same data, calendar, filters and paging) with
   * their times instead of their notices (Daily Plan -> Timeline).
   */
  @Input() mode: 'dependencies' | 'timeline' = 'dependencies';
  /** open the Critical Path of this workflow once the data is loaded (switch from the other view) */
  @Input() focusPath: string | null = null;
  /** switch to the other view for a Critical Path; the host selects the tab and passes focusPath */
  @Output() switchView = new EventEmitter<{ view: 'dependencies' | 'timeline'; path: string }>();
  /** host element: the calendar is looked up inside this component (Dependencies and Timeline tab can exist together) */
  private hostEl: ElementRef = inject(ElementRef);
  @Output() checkedNotices = new EventEmitter<any>();

  selectedDate: Date;
  planSchemaId: any;
  isClosed: false;
  isOpen: false;
  isLoaded: boolean;
  data: any;
  plansFilters: any;
  noticeBoards: any[] = [];
  noticeSpaceKey: any[] = [];
  loading: boolean;
  allChecked = false;
  searchValue = '';
  indeterminate = false;
  isVisible = false;
  noticePath: any;
  isPathDisplay = true;
  checked = false;
  listOfCurrentPageData: readonly Data[] = [];
  setOfCheckedId = new Set<number>();
  mapOfCheckedId = new Set();
  pageSize: number = 10;
  sideBar: any = {orders: []};
  private lastLoadedMonthYear: string = '';
  private plansKnown = false;
  private selectedDayPending = false;

  private depPendingHTTPRequests$ = new Subject<void>();
  private subscription1: Subscription;
  private searchSubscription: Subscription;
  private searchInput$ = new Subject<string>();
  private refreshTimer: any;
  /**
   * Reload control (load tests: events arrive every 2-3 s while orders run; a reload with many orders takes
   * longer, so reloads piled up, the view showed the spinner only and the backend was flooded):
   * - never two reloads at the same time: an event during a reload only queues one more reload,
   * - reloads caused by events keep a minimum interval (EVENT_RELOAD_MS),
   * - the spinner is shown for a new day only; later reloads keep the shown data until the new data is there,
   * - user actions (another day, Post Notice, Modify start times) reload at once; an older response that
   *   arrives later is ignored (loadSeq).
   */
  private snapshotLoading = false;
  private reloadQueued = false;
  private lastLoadEnd = 0;
  private loadSeq = 0;
  workflowData: any;
  totalWorkflows: number = 0;
  totalNotices: number = 0;

  // ---- JOC-2320: Critical Paths (workflows connected through notices)
  model: DepGraph | null = null;
  /** groups after the Notices Announced/Present buttons and the search */
  visibleGroups: DepGroup[] = [];
  pagedGroups: DepGroup[] = [];
  private expandedGroups = new Set<string>();
  private openedFolds = new Set<string>();
  private groupViews = new Map<string, GroupView>();
  private statusCache = new Map<string, PathStatus>();
  private searchText = '';
  /** number of visible Critical Paths per health status, for the summary above the list */
  healthCounts: Record<string, number> = {intervention: 0, waiting: 0, ok: 0, success: 0, inactive: 0};
  /** visible Critical Paths that need or may need attention (health other than "No Orders") */
  activeGroups: DepGroup[] = [];
  /** visible Critical Paths without orders; folded into one row at the end of the list */
  inactiveGroups: DepGroup[] = [];
  showInactive = false;
  /** summary chips of the Critical Paths found (search and notice filter applied) */
  chips: CategoryChip[] = [];
  /** chips grouped by severity (Intervention, Attention, Routine, Success) */
  chipGroups: { sev: Severity; chips: CategoryChip[] }[] = [];
  /** selected chips (category keys); a Critical Path is shown if it matches any of them */
  selectedCategories = new Set<string>();
  /**
   * collapsed chips (category keys): all their Critical Paths are hidden in the list (no exceptions).
   */
  collapsedCategories = new Set<string>();
  // ---- Timeline (JOC-2343)
  /** rows of the Timeline list for the current page */
  timelineRows: TimelineRow[] = [];
  /** time used for the estimates of the current response */
  timelineNow = Date.now();
  /** moves "now" forward every minute (Timeline): the now line and the estimates follow the time */
  private timelineClock: any = null;
  /** target completion time per Critical Path (group id -> ms) */
  private timelineTargets = new Map<string, number>();
  /**
   * Order history of the Plan day per workflow: the first successfully completed order (earliest planned
   * start) and the start of orders that are still running (by order ID). The first order of the day is the
   * earlier one of this history entry and the earliest live order (the first set of orders counts).
   */
  private historyTimes = new Map<string, HistoryOfDay>();
  /** follow-up reloads after "Modify start times" (MODIFY_RELOAD_MS) */
  private modifyReloadTimers: any[] = [];
  /** steps rendered so far per opened Critical Path; grows to the step limit in portions (RENDER_CHUNK) */
  private renderedSteps = new Map<string, number>();
  private renderTimer: any = null;
  /**
   * Time consumption per workflow from the API workflows/time_consumption (by full path and by name).
   * Calculated on the fly from the order history by the server, so it is cached: per Plan day and for
   * TIME_CONSUMPTION_TTL, and only workflows not yet known are requested again.
   */
  private timeConsumption = new Map<string, WorkflowDurations>();
  private timeConsumptionDay: string | null = null;
  private timeConsumptionAt = 0;
  /** workflows whose time consumption is being requested (no second request for the same workflows) */
  private statsPending = new Set<string>();
  private timelineCache = new Map<string, { timing: PathTiming; plan: TargetPlan | null }>();
  private pendingFocus: string | null = null;
  /** number of steps rendered per opened Critical Path (STEP_PAGE steps at first) */
  private stepLimits = new Map<string, number>();
  /** steps whose "Receives Notice" list is shown in full */
  private expandedWaits = new Set<string>();
  /**
   * Notice boards selected for "Post Notice" (board names). The checkbox is offered once per board in an
   * opened Critical Path and only while no notice is posted for the selected day.
   */
  selectedBoards = new Set<string>();
  /** workflow whose orders the side panel shows, to refresh it with every new response */
  private sideBarPath: string | null = null;
  /** Plan day of the last response: a new day starts with the default collapse state again */
  private lastPlanDay: string | null = null;
  /** Critical Paths hidden by collapsed chips */
  collapsedCount = 0;
  /** steps whose "Posts Notice" list is shown in full */
  private expandedPosts = new Set<string>();
  private categoryCache = new Map<string, PathCategory>();
  private richCache = new Map<string, RichPart[]>();
  /** visible Critical Paths that cannot complete (dependency without matching order or poster) */
  blockedPathCount = 0;
  /** timing of the last load, for measuring the performance impact (see console and footer tooltip) */
  lastPerf: { requestMs: number; buildMs: number; workflows: number; dependencies: number; paths: number } | null = null;
  viewMode: 'table' | 'graph' = 'graph';
  private pathViewModes = new Map<string, 'table' | 'graph'>();

  constructor(
    public coreService: CoreService,
    private orderPipe: OrderPipe,
    private cd: ChangeDetectorRef,
    private dataService: DataService,
    public workflowService: WorkflowService,
    private modal: NzModalService,
    private translate: TranslateService,
  ) {
    this.subscription1 = dataService.eventAnnounced$.subscribe(res => {
      if (res) {
        this.refresh(res);
      }
    });
  }

  ngOnInit(): void {
    this.isPathDisplay = sessionStorage['displayFoldersInViews'] == 'false';
    this.viewMode = this.readViewMode();
    this.plansFilters = this.coreService.getPlansTab();
    this.selectedDate = this.plansFilters.selectedDate || new Date(new Date().setHours(0, 0, 0, 0));
    this.pageSize = this.plansFilters.filter.entryPerPage || 10;
    if (!this.plansFilters.filter.currentPage) {
      this.plansFilters.filter.currentPage = 1;
    }
    this.searchSubscription = this.searchInput$.pipe(debounceTime(300)).subscribe(() => this.applyFilters());
    this.initConf();
    const dailyPlanFilters = this.coreService.getDailyPlanTab();
    if (this.mode === 'timeline') {
      this.timelineClock = setInterval(() => this.tickTimeline(), 60000);
    }
    if (dailyPlanFilters.tabIndex === 1 || this.mode === 'timeline') {
      this.loadSelectedDay();
    }
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['focusPath'] && changes['focusPath'].currentValue) {
      this.pendingFocus = changes['focusPath'].currentValue;
      if (this.model) {
        this.applyFocus();
      }
    }
    if (changes['parentLoaded'] && changes['parentLoaded'].currentValue) {
      setTimeout(() => {
        this.initConf();
        this.loadSelectedDay();
      }, 300);
    }
  }

  ngOnDestroy(): void {
    if (this.timelineClock) {
      clearInterval(this.timelineClock);
    }
    this.plansFilters.selectedDate = this.selectedDate;
    this.subscription1.unsubscribe();
    this.searchSubscription?.unsubscribe();
    clearTimeout(this.refreshTimer);
    this.modifyReloadTimers.forEach(t => clearTimeout(t));
    clearTimeout(this.renderTimer);
    this.depPendingHTTPRequests$.next();
    this.depPendingHTTPRequests$.complete();
  }

  /**
   * The calendar element of this component. Both the Dependencies and the Timeline tab contain an element
   * with id "full-calendar2" (styles depend on it); a global $('#full-calendar2') would find the calendar of
   * the other tab, so the lookup is limited to this component's own element.
   */
  private calendarDom(): any {
    return $(this.hostEl.nativeElement).find('#full-calendar2').first();
  }

  private initConf(): void {
    setTimeout(() => {
      const dom = this.calendarDom();
      if (!dom.data('calendar')) {
        dom['calendar']({
          view: 'month',
          language: this.coreService.getLocale(),
          selectedDate: this.selectedDate,
          clickDay: (e) => {
            this.selectedDate = e.date;
            this.plansFilters.filter.currentPage = 1;
            this.expandedGroups.clear();
            this.openedFolds.clear();
            this.loadSelectedDay();
            this.cd.markForCheck();
          },
          renderEnd: (e) => {
            const visibleDate = e?.startDate || new Date();
            const currentMonthYear = `${visibleDate.getFullYear()}-${visibleDate.getMonth()}`;
            if (this.lastLoadedMonthYear !== currentMonthYear) {
              this.lastLoadedMonthYear = currentMonthYear;
              this.loadPlans();
            }
          },
          rangeEnd: (e) => {
          }
        });
      }
    }, 100);
  }

  loadPlans(): void {
    this.isLoaded = false;
    const requestPayload: any = {
      controllerId: this.schedulerId,
      planSchemaIds: ['Global', 'DailyPlan']
    };
    this.coreService.post('plans/ids', requestPayload)
      .subscribe({
        next: (res) => {
          // a snapshot still loading keeps the spinner until its data is there
          this.isLoaded = !this.snapshotLoading;
          this.processData(res);
          this.onPlansKnown();
        },
        error: () => {
          this.isLoaded = !this.snapshotLoading;
          this.onPlansKnown();
        }
      });
  }

  private onPlansKnown(): void {
    this.plansKnown = true;
    if (this.selectedDayPending) {
      this.loadSelectedDay();
    }
    this.cd.markForCheck();
  }

  /** background = reload caused by events (keeps the shown data, may be skipped while loading) */
  private loadSelectedDay(background = false): void {
    if (!this.plansKnown) {
      this.selectedDayPending = true;
      return;
    }
    this.selectedDayPending = false;
    const day = this.coreService.getStringDate(this.selectedDate);
    const plan = this.noticeSpaceKey.find(p => this.coreService.getStringDate(p.startDate) === day);
    if (plan) {
      this.planSchemaId = plan.planSchemaId;
      this.isClosed = plan.isClosed;
      this.isOpen = plan.isOpen;
      this.loadAdditionaSnapshotlData(background);
    } else {
      this.planSchemaId = null;
      this.isClosed = false;
      this.isOpen = false;
      this.setWorkflowData(null);
    }
  }

  setView(view): void {
    this.plansFilters.filter.calView = view;
  }

  processData(data: any): void {
    if (!data || !data.plans) {
      return;
    }
    const planDates = data.plans.map((plan: any) => {
      const noticeSpaceKey = plan.planId?.noticeSpaceKey || '';
      return {
        startDate: this.convertStringToDate(noticeSpaceKey),
        endDate: this.convertStringToDate(noticeSpaceKey),
        color: plan.closed ? 'orange' : 'blue',
        planSchemaId: plan.planId?.planSchemaId,
        isClosed: plan?.state?._text === 'CLOSED',
        isOpen: plan?.state?._text === 'OPEN'
      };
    });
    this.noticeSpaceKey = planDates;
    const formattedSelectedDate = this.coreService.getStringDate(this.selectedDate);
    const matchingPlan = this.noticeSpaceKey.find(p =>
      this.coreService.getStringDate(p.startDate) === formattedSelectedDate
    );
    if (matchingPlan) {
      this.planSchemaId = matchingPlan.planSchemaId;
      this.isClosed = matchingPlan.isClosed;
      this.isOpen = matchingPlan.isOpen;
    } else {
      this.planSchemaId = null;
      this.isClosed = false;
      this.isOpen = false;
    }
    const calendar = this.calendarDom().data('calendar');
    if (calendar) {
      calendar.setDataSource(planDates);
    }
  }

  private convertStringToDate(date): any {
    if (typeof date === 'string') {
      return this.coreService.getDate(date);
    } else {
      return date;
    }
  }

  navToWorkflow(workflowName, type): void {
    this.coreService.showWorkflow(workflowName)
  }

  showBoard(board): void {
    this.coreService.showBoard(board);
  }

  onCheckAll(checked: boolean): void {
    this.noticeBoards.forEach(board => board.checked = checked);
    this.updateCheckedStatus();
  }

  updateCheckedStatus(): void {
    const checkedBoards = this.noticeBoards.filter(board => board.checked);
    this.allChecked = checkedBoards.length === this.noticeBoards.length;
    this.indeterminate = checkedBoards.length > 0 && checkedBoards.length < this.noticeBoards.length;
  }

  onSelect(path): void {
    this.isVisible = true;
    this.noticePath = path;
    const reportDrawer = document.querySelector('.report-drawer') as HTMLElement;
    if (reportDrawer) {
      reportDrawer.style.marginRight = '24px';
    }
  }

  closePanel(): void {
    this.isVisible = false;
    const reportDrawer = document.querySelector('.report-drawer') as HTMLElement;
    if (reportDrawer) {
      reportDrawer.style.marginRight = '0px';
    }
  }

  sort(propertyName): void {
    this.plansFilters.filter.reverse = !this.plansFilters.filter.reverse;
    this.plansFilters.filter.sortBy = propertyName;
    this.noticeBoards = this.orderPipe.transform(this.noticeBoards, this.plansFilters.filter.sortBy, this.plansFilters.filter.reverse);
    this.reset();
  }

  reset(): void {
    this.noticeBoards.forEach(board => board.checked = false);
    this.allChecked = false;
    this.indeterminate = false;
  }

  onCurrentPageDataChange(listOfCurrentPageData: readonly Data[]): void {
    this.listOfCurrentPageData = listOfCurrentPageData;
    this.refreshCheckedStatus();
  }

  refreshCheckedStatus(): void {
    const listOfEnabledData = this.listOfCurrentPageData;
    this.checked = listOfEnabledData.every(({path}) => this.setOfCheckedId.has(path));
    this.indeterminate = listOfEnabledData.some(({path}) => this.setOfCheckedId.has(path)) && !this.checked;
  }

  onItemChecked(path: number, checked: boolean): void {
    this.updateCheckedSet(path, checked);
    this.refreshCheckedStatus();
  }

  onAllChecked(checked: boolean): void {
    this.listOfCurrentPageData.forEach(({path}) => this.updateCheckedSet(path, checked));
    this.refreshCheckedStatus();
  }

  updateCheckedSet(path: number, checked: boolean): void {
    if (checked) {
      this.setOfCheckedId.add(path);
    } else {
      this.setOfCheckedId.delete(path);
    }
    const mapOfCheckedId = {mapOfCheckedId: this.mapOfCheckedId, setOfCheckedId: this.setOfCheckedId};
    this.checkedNotices.emit(mapOfCheckedId);
  }

  post(board: any, notice = null, boardType: string): void {
    if (boardType === "Plannable" && notice !== null) {
      const endpoint = 'notices/post';
      const obj: any = {controllerId: this.schedulerId, auditLog: {}};
      const noticeBoardPath = board.path;
      const noticeIds = board.children.map(item => item.id);
      obj.notices = [];
      obj.notices.push({noticeBoardPath: noticeBoardPath, noticeIds: noticeIds});
      this.coreService.post(endpoint, obj).subscribe({
        next: (res) => {
        }
      });
    } else if (boardType === "Plannable" && notice === null) {
      this.modal.create({
        nzTitle: undefined,
        nzContent: PostModalComponent,
        nzClassName: 'lg',
        nzAutofocus: null,
        nzData: {
          board,
          notice,
          controllerId: this.schedulerId,
          preferences: this.preferences,
          singular: true,
          showNoticeId: true
        },
        nzFooter: null,
        nzClosable: false,
        nzMaskClosable: false
      });
    } else {
      this.modal.create({
        nzTitle: undefined,
        nzContent: PostModalComponent,
        nzClassName: 'lg',
        nzAutofocus: null,
        nzData: {board, notice, controllerId: this.schedulerId, preferences: this.preferences, singular: true},
        nzFooter: null,
        nzClosable: false,
        nzMaskClosable: false
      });
    }
  }

  delete(board, notice): void {
    if (this.preferences.auditLog) {
      const comments = {radio: 'predefined', type: 'Notice Board', operation: 'Delete', name: notice?.id};
      const modal = this.modal.create({
        nzTitle: undefined,
        nzContent: CommentModalComponent,
        nzData: {comments},
        nzFooter: null,
        nzClosable: false,
        nzMaskClosable: false
      });
      modal.afterClose.subscribe(result => {
        if (result) {
          this._delete(board, notice, result);
        }
        this.cd.markForCheck();
      });
    } else {
      const modal = this.modal.create({
        nzTitle: undefined,
        nzContent: ConfirmModalComponent,
        nzData: {
          type: 'Delete',
          title: 'delete',
          message: notice ? 'deleteNotice' : 'deleteSelectedNotice',
          objectName: notice?.id
        },
        nzFooter: null,
        nzClosable: false,
        nzMaskClosable: false
      });
      modal.afterClose.subscribe((result) => {
        if (result) {
          this._delete(board, notice, {});
        }
        this.cd.markForCheck();
      });
    }
  }

  private _delete(board, notice, comments): void {
    if (notice) {
      this.coreService.post('notice/delete', {
        controllerId: this.schedulerId,
        noticeBoardPath: board.path,
        noticeId: notice.id,
        auditLog: comments
      }).subscribe(() => {
        for (let i = 0; i < board.notices.length; i++) {
          if (board.notices[i].id === notice.id) {
            board.notices.splice(i, 1);
            break;
          }
        }
        board.notices = [...board.notices];
        this.cd.markForCheck();
      });
    } else {
      this.deleteAll(board, comments);
    }
  }

  postAllNotices(): void {
    const paths = Array.from(this.setOfCheckedId);
    this.modal.create({
      nzTitle: undefined,
      nzContent: PostModalComponent,
      nzClassName: 'lg',
      nzAutofocus: null,
      nzData: {paths, controllerId: this.schedulerId, preferences: this.preferences},
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: false
    });
  }

  private deleteAll(board, comments): void {
    if (board) {
      if (!board.notices) {
        this.getNoticeBoards({noticeBoardPaths: [board.path], controllerId: this.schedulerId}, (data) => {
          if (data && data.length > 0) {
            board.notices = data[0].notices;
            this._deleteAll(board, comments);
          }
        });
      } else {
        this._deleteAll(board, comments);
      }
    }
  }

  private _deleteAll(board, comments): void {
    let ids = [];
    if (board.notices) {
      board.notices.forEach(item => {
        if (item.state && item.state._text !== 'EXPECTED') {
          ids.push(item.id);
        }
      });
    }
    if (ids.length > 0) {
      this.coreService.post('notices/delete', {
        controllerId: this.schedulerId,
        noticeBoardPath: board.path,
        noticeIds: ids,
        auditLog: comments
      }).subscribe(() => {
        board.notices = board.notices.filter(item => item.state && item.state._text === 'EXPECTED');
        board.notices = [...board.notices];
        this.cd.markForCheck();
      });
    }
  }

  private getNoticeBoards(obj, cb): void {
    obj.limit = this.preferences.maxBoardRecords;
    this.coreService.post('notice/boards', obj).subscribe({
      next: (res: any) => {
        cb(res.noticeBoards);
      },
      error: () => {
        cb();
      }
    });
  }

  // ===================================================================== loading

  loadAdditionaSnapshotlData(background = false) {
    const day = this.coreService.getStringDate(this.selectedDate);
    this.loadData('workflows/boards/snapshot', {
      controllerId: this.schedulerId,
      planSchemaIds: ["Global", "DailyPlan"],
      noticeSpaceKeys: [day],
      // without it the response has no `orders` part: no order details, no failed orders
      includeOrders: true
    }, day, background);
  }

  /**
   * The Controller's orders of the selected Plan, for the workflows of the snapshot only.
   * The snapshot lists just the orders that wait at or are due to post a notice; the Controller
   * knows every order, including ad hoc orders that are not part of the Daily Plan, with its live
   * state (e.g. SUSPENDED). The request cannot filter by Plan, so this is done here.
   * A failure does not block the view: it then falls back to the orders of the snapshot.
   */
  private loadControllerOrders(day: string, workflowPaths: string[]): Observable<any[] | null> {
    if (workflowPaths.length === 0) {
      return of([]);
    }
    return this.coreService.post('orders', {
      controllerId: this.schedulerId,
      workflowIds: workflowPaths.map(path => ({path})),
      compact: true,
      withoutWorkflowTags: true,
      limit: -1
    }).pipe(
      map((res: any) => (res?.orders || []).filter((o: any) => this.isOrderOfPlan(o, day))),
      catchError(() => {
        console.warn('[Dependencies] orders failed; workflows are shown with the orders of the snapshot only.');
        return of(null);
      })
    );
  }

  /**
   * Workflows whose orders of the selected Plan completed successfully, from the order history.
   * A completed order leaves the workflow, so without the history a fulfilled Critical Path would
   * look as if its orders were missing. Only top-level orders of the Plan day count (order IDs start
   * with "#YYYY-MM-DD#"; child orders of forks contain "|"). The filter is repeated here, so the
   * result is right even if the API ignores parts of it.
   * Returns null if the history cannot be read: the model then uses posted notices instead.
   */
  /**
   * JOC-2343: average time consumption per workflow (API workflows/time_consumption, values in seconds).
   * count 0 = no data. For cyclic workflows the duration of one cycle (cycleStatistics) is used.
   * The server calculates the statistics on the fly from the order history, so the result is cached per
   * Plan day for TIME_CONSUMPTION_TTL: event-driven reloads only request workflows not yet known.
   * Errors leave the workflows without data ("no data"); the view must not break.
   */
  /** Empties the statistics cache for another Plan day or after TIME_CONSUMPTION_TTL. */
  private expireTimeConsumption(day: string): void {
    const expired = Date.now() - this.timeConsumptionAt > TIME_CONSUMPTION_TTL;
    if (day !== this.timeConsumptionDay || expired) {
      this.timeConsumption.clear();
      this.timeConsumptionDay = day;
      this.timeConsumptionAt = Date.now();
    }
  }

  private loadTimeConsumption(day: string, workflowPaths: string[]): Observable<boolean> {
    this.expireTimeConsumption(day);
    const missing = Array.from(new Set(workflowPaths)).filter(p => !this.timeConsumption.has(p));
    if (missing.length === 0) {
      return of(true);
    }
    const started = performance.now();
    const toMs = (v: any) => (typeof v === 'number' ? v * 1000 : null);
    return this.coreService.post('workflows/time_consumption', {
      controllerId: this.schedulerId,
      // versionId is optional: without it the statistics of the workflow (current version) are returned
      workflowIds: missing.map(path => ({path}))
    }).pipe(
      map((res: any) => {
        (res?.workflows || []).forEach((w: any) => {
          const cycle = w?.cycleStatistics;
          const useCycle = !!cycle && cycle.count > 0;
          const st = useCycle ? cycle : (w?.statistics || {count: 0});
          const d: WorkflowDurations = {
            avgMs: st.count > 0 ? toMs(st.average) : null,
            minMs: st.count > 0 ? toMs(st.min) : null,
            maxMs: st.count > 0 ? toMs(st.max) : null,
            count: st.count || 0,
            perCycle: useCycle
          };
          // the response returns full paths; keep them also by name in case the request used names
          if (w?.path) {
            this.timeConsumption.set(w.path, d);
            this.timeConsumption.set(nameOf(w.path), d);
          }
        });
        // requested workflows without an entry in the response: no data (not requested again until expiry)
        missing.forEach(p => {
          if (!this.timeConsumption.has(p)) {
            this.timeConsumption.set(p, {avgMs: null, minMs: null, maxMs: null, count: 0, perCycle: false});
          }
        });
        console.debug('[Timeline] time_consumption:', missing.length, 'workflows in', Math.round(performance.now() - started), 'ms');
        return true;
      }),
      catchError(err => {
        console.warn('[Timeline] workflows/time_consumption failed; durations are shown as "no data".', err);
        return of(false);
      })
    );
  }

  private loadOrderHistory(day: string, workflowPaths: string[]): Observable<Set<string> | null> {
    if (workflowPaths.length === 0) {
      return of(new Set<string>());
    }
    const paths = new Set(workflowPaths);
    // orders of a Plan day run on that day; one day earlier covers time zone differences.
    // The API requires a full ISO 8601 timestamp (a date alone fails with JOC-420); without an offset it is
    // read in timeZone.
    const from = new Date(day + 'T00:00:00');
    from.setDate(from.getDate() - 1);
    const pad = (x: number) => String(x).padStart(2, '0');
    const body: any = {
      controllerId: this.schedulerId,
      dateFrom: `${from.getFullYear()}-${pad(from.getMonth() + 1)}-${pad(from.getDate())}T00:00:00`,
      historyStates: ['SUCCESSFUL', 'INCOMPLETE'],
      orders: Array.from(paths).map(workflowPath => ({workflowPath})),
      limit: -1
    };
    if (this.preferences?.zone) {
      body.timeZone = this.preferences.zone;
    }
    return this.coreService.post('orders/history', body).pipe(
      map((res: any) => {
        const done = new Set<string>();
        const times = new Map<string, HistoryOfDay>();
        (res?.history || []).forEach((h: any) => {
          // OrderHistoryItem: workflow (path), orderId, state._text SUCCESSFUL | INCOMPLETE | FAILED;
          // child orders of forks are nested in children and not counted
          const path = h?.workflow;
          const id = String(h?.orderId || '');
          const state = h?.state?._text;
          if (!path || !paths.has(path) || id.includes('|') || !id.startsWith('#' + day + '#')) {
            return;
          }
          if (state === 'SUCCESSFUL') {
            done.add(path);
          }
          // Timeline: the first completed order of the day, and the start of orders still running.
          // Before, the earliest history entry of any state was taken as "the" order of the workflow and its
          // start was combined with a later live order (e.g. after midnight): Net / Gross of 13 h 45 min.
          const toMs = (v: any) => (v ? new Date(v).getTime() : null);
          let entry = times.get(path);
          if (!entry) {
            entry = {done: null, started: new Map<string, number>()};
            times.set(path, entry);
          }
          if (state === 'SUCCESSFUL') {
            const planned = toMs(h.plannedTime) ?? toMs(h.startTime);
            const prev = entry.done;
            if (!prev || (planned ?? Infinity) < (prev.planned ?? Infinity)) {
              entry.done = {planned, start: toMs(h.startTime), end: toMs(h.endTime)};
            }
          } else if (h.startTime) {
            entry.started.set(id, toMs(h.startTime));
          }
        });
        this.historyTimes = times;
        return done;
      }),
      catchError(() => {
        console.warn('[Dependencies] orders/history failed; completed workflows are recognised by posted notices only.');
        return of(null);
      })
    );
  }

  /**
   * An order belongs to the selected Plan if its plan key is the selected day, or if it belongs to
   * the Global plan schema. Without plan information the date in the order ID decides
   * (order IDs start with "#YYYY-MM-DD#"). Cancelled orders will not post any notice.
   */
  private isOrderOfPlan(o: any, day: string): boolean {
    if (!o?.orderId || o.state?._text === 'CANCELLED') {
      return false;
    }
    if (o.planId) {
      return o.planId.noticeSpaceKey === day || o.planId.planSchemaId === 'Global';
    }
    const m = /^#(\d{4}-\d{2}-\d{2})#/.exec(o.orderId);
    return !!m && m[1] === day;
  }

  /**
   * The snapshot restricted to the selected Plan day. Global Notice Boards deliver the orders and
   * notices of every day (the notice id is the day), so orders, order ids and notices of other
   * days are removed; otherwise e.g. a failed order of 29 Oct would show on 30 Oct.
   */
  private snapshotOfPlan(res: any, day: string): any {
    if (!res) {
      return res;
    }
    const orders: Record<string, any> = {};
    Object.entries(res.orders || {}).forEach(([id, o]: [string, any]) => {
      if (this.isOrderOfPlan(o, day)) {
        orders[id] = o;
      }
    });
    const keepId = (id: string) => {
      const o = res.orders?.[id] || this.controllerOrderOf(id);
      if (o) {
        return this.isOrderOfPlan(o, day);
      }
      const m = /^#(\d{4}-\d{2}-\d{2})#/.exec(id || '');
      return !m || m[1] === day;
    };
    const workflow = (w: any) => {
      const expectingOrderIds = (w.expectingOrderIds || []).filter(keepId);
      return {
        ...w,
        expectingOrderIds,
        presentDueOrderIds: (w.presentDueOrderIds || []).filter(keepId),
        futureDueOrderIds: (w.futureDueOrderIds || []).filter(keepId),
        // the counter covers all days; with ids it can be recounted for this day
        numOfExpectingOrders: (w.expectingOrderIds || []).length ? expectingOrderIds.length : w.numOfExpectingOrders
      };
    };
    const noticeBoards: Record<string, any> = {};
    Object.entries(res.noticeBoards || {}).forEach(([key, b]: [string, any]) => {
      if (b?.planId?.planSchemaId === 'Global' && Array.isArray(b.notices)) {
        // counters cover all days: drop them so that the notices of this day are counted
        const {numOfNotices, numOfAnnouncements, numOfPostedNotices, numOfExpectedNotices, numOfExpectingOrders, ...rest} = b;
        // the notice ID comes from the board's expression: the date ("2026-11-03"), date and order name
        // ("2026-11-03root") or a fixed key. Keep the notices of this day and those with a fixed key;
        // drop those of other days.
        const notices = b.notices.filter((n: any) => {
          const id = String(n?.id ?? '');
          return id.startsWith(day) || !/^\d{4}-\d{2}-\d{2}/.test(id);
        })
          .map((n: any) => ({...n, expectingOrderIds: (n.expectingOrderIds || []).filter(keepId)}));
        noticeBoards[key] = {...rest, notices};
      } else {
        noticeBoards[key] = b;
      }
    });
    return {
      ...res,
      orders,
      noticeBoards,
      postingWorkflows: (res.postingWorkflows || []).map(workflow),
      expectingWorkflows: (res.expectingWorkflows || []).map(workflow),
      consumingWorkflows: (res.consumingWorkflows || []).map(workflow)
    };
  }

  /** An order of the Controller response by id (set while the response is processed). */
  private controllerOrderOf(id: string): any {
    return this.pendingControllerOrders?.get(id);
  }

  private pendingControllerOrders: Map<string, any> | null = null;

  /** Paths of all workflows in a snapshot response. */
  private snapshotWorkflowPaths(res: any): string[] {
    const paths = new Set<string>();
    ['postingWorkflows', 'expectingWorkflows', 'consumingWorkflows'].forEach(key => {
      (res?.[key] || []).forEach((w: any) => w?.path && paths.add(w.path));
    });
    return Array.from(paths);
  }

  /**
   * Always asks the API: dependencies are resolved live from the Controller and change
   * whenever orders are added or cancelled, so responses are never reused.
   */
  private loadData(url: string, body: any, planDay?: string, background = false): void {
    if (background && this.snapshotLoading) {
      // an event reload while loading: run once more afterwards
      this.reloadQueued = true;
      return;
    }
    if (!background) {
      // a user action replaces a pending event reload
      clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
    const seq = ++this.loadSeq;
    this.snapshotLoading = true;
    // spinner only for another day (or the first load); a reload of the same day keeps the shown data
    if (!planDay || planDay !== this.lastPlanDay || !this.model) {
      this.isLoaded = false;
    }
    const started = performance.now();
    const snapshot$: Observable<any> = this.coreService.post(url, body);
    // the Controller's orders are requested for the workflows of the snapshot, so after it
    // and the order history, to recognise workflows whose orders completed (fulfilled Critical Paths).
    // Time consumption statistics are not loaded here: only for opened Critical Paths (Timeline).
    type Loaded = [any, any[] | null, Set<string> | null];
    const request: Observable<Loaded> = planDay
      ? snapshot$.pipe(switchMap(res => {
        const paths = this.snapshotWorkflowPaths(res);
        return forkJoin([this.loadControllerOrders(planDay, paths), this.loadOrderHistory(planDay, paths)])
          .pipe(map(([items, done]) => [res, items, done] as Loaded));
      }))
      : snapshot$.pipe(map(res => [res, null, null] as Loaded));
    request.pipe(takeUntil(this.depPendingHTTPRequests$)).subscribe({
      next: ([res, controllerOrders, completedPaths]) => {
        if (seq !== this.loadSeq) {
          // a newer load (user action) was started meanwhile: this response is outdated
          return;
        }
        const received = performance.now();
        this.isLoaded = true;
        if (planDay && planDay !== this.lastPlanDay) {
          // another day: nothing collapsed, all Critical Paths are listed
          this.lastPlanDay = planDay;
          this.collapsedCategories.clear();
        }
        this.pendingControllerOrders = new Map((controllerOrders || []).map((o: any) => [o.orderId, o]));
        this.setWorkflowData(planDay ? this.snapshotOfPlan(res, planDay) : res, controllerOrders, completedPaths);
        this.pendingControllerOrders = null;
        const built = performance.now();
        this.lastPerf = {
          requestMs: Math.round(received - started),
          buildMs: Math.round(built - received),
          workflows: this.model?.nodes.size || 0,
          dependencies: this.model?.edges.length || 0,
          paths: this.model?.groups.length || 0
        };
        console.debug(`[Dependencies] ${url}: request ${this.lastPerf.requestMs} ms, build ${this.lastPerf.buildMs} ms, ` +
          `${this.lastPerf.workflows} workflows, ${this.lastPerf.dependencies} dependencies, ${this.lastPerf.paths} critical paths`);
        this.cd.markForCheck();
        this.loadFinished(seq);
        if (this.mode === 'timeline' && planDay) {
          this.loadOpenedStatistics(planDay);
        }
      },
      error: () => {
        if (seq === this.loadSeq) {
          this.isLoaded = true;
          this.cd.markForCheck();
        }
        this.loadFinished(seq);
      }
    });
  }

  /**
   * Time consumption statistics only for the opened Critical Paths (Andreas, load tests): the overview does
   * not need them, and requesting them for all workflows of all Critical Paths was too slow under load.
   * Requests only workflows not cached yet (and not already requested); recalculates the shown page after.
   */
  private loadOpenedStatistics(day: string): void {
    if (this.mode !== 'timeline' || !this.model) {
      return;
    }
    // first expire the cache (another day, or older than TIME_CONSUMPTION_TTL), so that opened Critical
    // Paths get current statistics again
    this.expireTimeConsumption(day);
    const paths = new Set<string>();
    this.model.groups.filter(g => this.expandedGroups.has(g.id)).forEach(g => g.nodes.forEach(p => {
      if (this.durationsOf(p) === undefined && !this.statsPending.has(p)) {
        paths.add(p);
      }
    }));
    if (paths.size === 0) {
      return;
    }
    const list = Array.from(paths);
    list.forEach(p => this.statsPending.add(p));
    this.loadTimeConsumption(day, list).subscribe(() => {
      list.forEach(p => this.statsPending.delete(p));
      this.timelineCache.clear();
      this.updatePage();
      this.cd.markForCheck();
    });
  }

  /** End of a load: run the reload queued by events meanwhile (with the minimum interval). */
  private loadFinished(seq: number): void {
    if (seq !== this.loadSeq) {
      return;
    }
    this.snapshotLoading = false;
    this.lastLoadEnd = Date.now();
    if (this.reloadQueued) {
      this.reloadQueued = false;
      this.scheduleEventReload();
    }
  }

  /** Builds the model from the current response; paging, search and opening a path reuse it. */
  private setWorkflowData(res: any, controllerOrders: any[] | null = null, completedPaths: Set<string> | null = null): void {
    this.workflowData = res || {};
    this.noticeBoards = res?.noticeBoards ? res.noticeBoards : [];
    this.controllerOrderIndex = new Map((controllerOrders || []).map(o => [o.orderId, o]));
    const planOrders: PlanOrder[] = (controllerOrders || []).map(o => ({
      orderId: o.orderId,
      workflowPath: o.workflowId?.path,
      state: o.state?._text
    }));
    this.model = res ? buildDependencyGraph(res, planOrders, completedPaths) : null;
    this.totalWorkflows = this.model ? this.model.nodes.size : 0;
    this.totalNotices = this.model ? this.model.boardCount : 0;
    this.groupViews.clear();
    this.statusCache.clear();
    this.categoryCache.clear();
    this.richCache.clear();
    this.orderIndex = null;
    if (this.model) {
      // keep paths open across live updates when they still exist
      this.expandedGroups.forEach(id => {
        if (!this.model.groupOf.has(id)) {
          this.expandedGroups.delete(id);
        }
      });
    } else {
      this.expandedGroups.clear();
    }
    // a board posted meanwhile is no longer offered for posting
    this.selectedBoards.forEach(b => {
      if (!this.model || dayBoardState(this.model, b) === 'posted') {
        this.selectedBoards.delete(b);
      }
    });
    this.refreshSideBar();
    this.timelineNow = Date.now();
    this.timelineCache.clear();
    this.applyFilters();
    if (this.pendingFocus) {
      this.applyFocus();
    }
  }

  // ===================================================================== post notices

  isBoardSelected(board: string): boolean {
    return this.selectedBoards.has(board);
  }

  toggleBoardSelection(board: string, checked: boolean): void {
    if (checked) {
      this.selectedBoards.add(board);
    } else {
      this.selectedBoards.delete(board);
    }
    this.cd.markForCheck();
  }

  clearBoardSelection(): void {
    this.selectedBoards.clear();
    this.cd.markForCheck();
  }

  /** Workflows of the view that receive (expect or consume) the board. */
  private receiversOf(board: string): string[] {
    const paths: string[] = [];
    this.model?.nodes.forEach(n => {
      if (n.expectNotices.includes(board) || n.consumeNotices.includes(board)) {
        paths.push(n.path);
      }
    });
    return paths;
  }

  /** Workflows that receive one of the selected boards: the permission is checked per workflow folder. */
  private receiversOfSelected(): string[] {
    return Array.from(new Set(Array.from(this.selectedBoards).flatMap(b => this.receiversOf(b))));
  }

  /**
   * Same rules as "Post all" in the Workflows view: the Controller permission to post notices, and the
   * permission "post" for the folder of a workflow concerned.
   */
  canPostNotices(): boolean {
    if (!this.permission?.currentController?.noticeBoards?.post) {
      return false;
    }
    const paths = this.receiversOfSelected();
    return paths.length === 0 || paths.some(p => this.coreService.hasWorkflowFolderPermission(p, 'post'));
  }

  /**
   * "Post Notice" posts notices of the selected boards for the selected Plan day (notices/post with notice
   * IDs, dialog mode planNotices). notices/post/expected, as used in the Workflows view, only posts for
   * orders that already wait and has no Plan Key: nothing was posted for a workflow without waiting order.
   * Notice IDs per board:
   * - IDs the board expects on this day (waiting orders) are posted exactly, e.g. "2026-11-03root",
   * - otherwise PLANNABLE: DailyPlan/<day>/-, GLOBAL: a notice key entered in the dialog, preset from the
   *   board's expression (date only -> the day, fixed key -> the key).
   */
  postSelectedNotices(): void {
    if (this.selectedBoards.size === 0 || !this.canPostNotices()) {
      return;
    }
    const day = this.coreService.getStringDate(this.selectedDate);
    const entries = Array.from(this.selectedBoards).map(name => this.postEntry(name, day));
    const unknown = entries.filter(e => e.boardType === 'GLOBAL' && e.noticeIds.length === 0);
    if (unknown.length === 0) {
      this.openPostDialog(entries, day);
      return;
    }
    // the notice key expression is not part of the snapshot: read it for the global boards concerned
    this.getNoticeBoards({noticeBoardPaths: unknown.map(e => e.noticeBoardPath), controllerId: this.schedulerId}, (boards) => {
      (boards || []).forEach((b: any) => {
        const e = unknown.find(x => x.noticeBoardPath === b.path || x.name === b.name);
        if (e) {
          e.noticeKey = this.presetNoticeKey(b.postOrderToNoticeId, day);
        }
      });
      this.openPostDialog(entries, day);
    });
  }

  /** Entry for the dialog: board path and type, and the notice IDs expected on this day. */
  private postEntry(name: string, day: string): any {
    const b = this.model?.boardOf(name) || {};
    const boardType = b.boardType === 'GLOBAL' || b.planId?.planSchemaId === 'Global' ? 'GLOBAL' : 'PLANNABLE';
    const expected = (b.notices || [])
      .filter((n: any) => String(n?.state?._text || n?.state || '').toUpperCase() !== 'POSTED')
      .map((n: any) => String(n.id))
      .filter((id: string) => !!id);
    const noticeIds = boardType === 'GLOBAL'
      ? expected
      : expected.map(id => id.startsWith('DailyPlan/') ? id : 'DailyPlan/' + day + '/' + (id || '-'));
    return {name, noticeBoardPath: b.path || name, boardType, noticeIds: Array.from(new Set(noticeIds)), noticeKey: ''};
  }

  /**
   * Notice key of a global board without expected notice, from its expression (as in the dialog for one
   * board): the date of the order ID -> the selected day; a fixed key -> that key; otherwise empty
   * (e.g. date and order name: the user enters the key).
   */
  private presetNoticeKey(expr: any, day: string): string {
    if (typeof expr !== 'string') {
      return '';
    }
    if (expr === "replaceAll($js7OrderId, '^#([0-9]{4}-[0-9]{2}-[0-9]{2})#.*$', '$1')") {
      return day;
    }
    return /[$()]/.test(expr) ? '' : expr.replace(/^'(.*)'$/, '$1');
  }

  private openPostDialog(entries: any[], day: string): void {
    this.modal.create({
      nzTitle: undefined,
      nzContent: PostModalComponent,
      nzClassName: 'lg',
      nzAutofocus: null,
      nzData: {planNotices: true, planKey: day, notices: entries, controllerId: this.schedulerId, preferences: this.preferences},
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: false
    }).afterClose.subscribe(result => {
      if (result) {
        this.selectedBoards.clear();
        // the NoticeBoardStateChanged events reload the view as well; this makes the change visible at once
        this.loadAdditionaSnapshotlData();
      }
      this.cd.markForCheck();
    });
  }

  // ===================================================================== search and notice buttons
  // (called from the template; they were dropped by mistake in an earlier revision)

  onSearchChange(): void {
    this.searchInput$.next(this.searchValue);
  }

  clearSearch(): void {
    this.searchValue = '';
    this.applyFilters();
  }

  /** "Notices Announced" (future) and "Notices Present" (present) buttons. */
  setNoticeStatus(status: string): void {
    if (!Array.isArray(this.plansFilters.filter.filterBy)) {
      this.plansFilters.filter.filterBy = [];
    }
    const index = this.plansFilters.filter.filterBy.indexOf(status);
    if (index === -1) {
      this.plansFilters.filter.filterBy.push(status);
    } else {
      this.plansFilters.filter.filterBy.splice(index, 1);
    }
    this.plansFilters.filter.currentPage = 1;
    this.applyFilters();
  }

  /** Notices Announced/Present and the search work on Critical Paths; the model is not rebuilt. */
  private applyFilters(): void {
    const search = (this.searchValue || '').trim().toLowerCase();
    if (search !== this.searchText) {
      // search matches are highlighted and never folded, so opened paths are laid out again
      this.searchText = search;
      this.groupViews.clear();
    }
    const filterBy: string[] = Array.isArray(this.plansFilters?.filter?.filterBy) ? this.plansFilters.filter.filterBy : [];
    const future = filterBy.includes('future');
    const present = filterBy.includes('present');
    const groups = this.model ? this.model.groups : [];
    this.visibleGroups = groups.filter(g => {
      if ((future || present) && !groupBoards(this.model, g).some(b => {
        const c = boardCounts(this.model.boardOf(b));
        return (future && c.announced > 0) || (present && c.posted > 0);
      })) {
        return false;
      }
      return !this.searchText || g.searchText.includes(this.searchText);
    });
    // fixed order: Intervention, Attention, Routine, Success; within a severity by category (chip
    // order), Critical Paths with orders before those without, then by name - stable across refreshes
    this.visibleGroups.sort((a, b) => this.compareGroups(a, b));
    // chips: one per category found, counting Critical Paths; they stay visible while filtering
    const counts = new Map<string, CategoryChip>();
    this.visibleGroups.forEach(g => {
      const cat = this.groupCategory(g);
      const chip = counts.get(cat.key) || {cat, count: 0};
      chip.count++;
      counts.set(cat.key, chip);
    });
    const rank = (key: string) => (CATEGORY_RANK.indexOf(key) + 1) || CATEGORY_RANK.length + 1;
    this.chips = [...counts.values()].sort((a, b) => rank(a.cat.key) - rank(b.cat.key));
    this.chipGroups = SEVERITIES
      .map(sev => ({sev, chips: this.chips.filter(c => this.categorySeverity(c.cat) === sev)}))
      .filter(grp => grp.chips.length > 0);
    const shown = this.selectedCategories.size
      ? this.visibleGroups.filter(g => this.selectedCategories.has(this.groupCategory(g).key))
      : this.visibleGroups;
    this.healthCounts = {intervention: 0, waiting: 0, ok: 0, success: 0, inactive: 0};
    this.blockedPathCount = 0;
    shown.forEach(g => {
      const st = this.groupStatus(g);
      this.healthCounts[st.health]++;
      if (st.blockType) {
        this.blockedPathCount++;
      }
    });
    // one list in severity order; a search shows every match, also of collapsed chips
    this.inactiveGroups = [];
    this.activeGroups = this.searchText ? shown : shown.filter(g => !this.isHiddenByCollapse(g));
    this.collapsedCount = shown.length - this.activeGroups.length;
    this.updatePage();
    this.cd.markForCheck();
  }

  /** Severity, chip order, with orders before without, name: the fixed order of the list. */
  private compareGroups(a: DepGroup, b: DepGroup): number {
    const sev = (g: DepGroup) => SEVERITIES.indexOf(this.groupSeverity(g));
    const rank = (g: DepGroup) => {
      const i = CATEGORY_RANK.indexOf(this.groupCategory(g).key);
      return i < 0 ? CATEGORY_RANK.length : i;
    };
    const withoutOrders = (g: DepGroup) => this.groupStatus(g).health === 'inactive' ? 1 : 0;
    const name = (g: DepGroup) => (g.ends[0] || g.id).toLowerCase();
    return (sev(a) - sev(b)) || (rank(a) - rank(b)) || (withoutOrders(a) - withoutOrders(b)) ||
      name(a).localeCompare(name(b)) || a.id.localeCompare(b.id);
  }

  /** Critical Paths are always listed together, in severity order (kept for the template). */
  get inactiveShown(): boolean {
    return true;
  }

  /** A collapsed chip hides all of its Critical Paths - for every chip the same, without exceptions. */
  private isHiddenByCollapse(g: DepGroup): boolean {
    return this.collapsedCategories.has(this.groupCategory(g).key);
  }

  isCollapsed(key: string): boolean {
    return this.collapsedCategories.has(key);
  }

  toggleCollapse(key: string, event?: Event): void {
    event?.stopPropagation();
    if (this.collapsedCategories.has(key)) {
      this.collapsedCategories.delete(key);
    } else {
      this.collapsedCategories.add(key);
    }
    this.applyFilters();
  }

  expandAll(): void {
    this.collapsedCategories.clear();
    this.applyFilters();
  }

  /** Number of notice boards shown in "Posts Notice" before "+N more" (profile setting, default 10). */
  get noticeLimit(): number {
    const v = parseInt(this.preferences?.dependencyNoticeLimit, 10);
    return v > 0 ? v : 10;
  }

  /**
   * Shown and hidden part of a list of a step, cached on the row: change detection calls these for every
   * row, and a new array each time would make Angular compare and re-render the lists again and again.
   */
  private listParts<T>(r: any, field: 'posts' | 'waits', expanded: boolean): { shown: T[]; hidden: T[] } {
    const cacheKey = '_' + field;
    const key = (expanded ? 'x' : 'c') + this.noticeLimit + ':' + r[field].length;
    let c = r[cacheKey];
    if (!c || c.key !== key) {
      const list: T[] = r[field];
      c = expanded ? {key, shown: list, hidden: []} : {key, shown: list.slice(0, this.noticeLimit), hidden: list.slice(this.noticeLimit)};
      r[cacheKey] = c;
    }
    return c;
  }

  visiblePosts(r: { node: DepNode; posts: string[] }): string[] {
    return this.listParts<string>(r, 'posts', this.expandedPosts.has(r.node.path)).shown;
  }

  hiddenPosts(r: { node: DepNode; posts: string[] }): string[] {
    return this.listParts<string>(r, 'posts', this.expandedPosts.has(r.node.path)).hidden;
  }

  /**
   * Conditions with alternatives of a rendered step, built on first use. Like the other notice lists
   * they show up to the notice limit of boards ("+N more" opens them together with "Receives Notice").
   */
  stepConditions(r: DependencyStep): ConditionToken[][] {
    if (!r.conditions) {
      r.conditions = r.node.conditions.filter(c => c.expr && exprHasOr(c.expr)).map(c => this.conditionTokens(c.expr, r.node.path));
    }
    const expanded = this.expandedWaits.has(r.node.path);
    const key = (expanded ? 'x' : 'c') + this.noticeLimit;
    const cache = r as any;
    if (cache._condKey !== key) {
      cache._condKey = key;
      cache._cond = expanded ? r.conditions : r.conditions.map(tokens => {
        let boards = 0;
        const cut = tokens.findIndex(t => t.t === 'board' && ++boards > this.noticeLimit);
        if (cut < 0) {
          return tokens;
        }
        const rest = tokens.slice(cut).filter(t => t.t === 'board').length;
        return [...tokens.slice(0, cut), {t: 'more', count: rest} as ConditionToken];
      });
    }
    return cache._cond;
  }

  /** "Receives Notice" lines of a step: limited like "Posts Notice" (a workflow can receive dozens). */
  visibleWaits(r: DependencyStep): any[] {
    return this.listParts<any>(r, 'waits', this.expandedWaits.has(r.node.path)).shown;
  }

  hiddenWaitCount(r: DependencyStep): number {
    return this.listParts<any>(r, 'waits', this.expandedWaits.has(r.node.path)).hidden.length;
  }


  isWaitsExpanded(path: string): boolean {
    return this.expandedWaits.has(path);
  }

  toggleWaits(path: string, event?: Event): void {
    event?.stopPropagation();
    if (this.expandedWaits.has(path)) {
      this.expandedWaits.delete(path);
    } else {
      this.expandedWaits.add(path);
    }
  }

  togglePosts(path: string, event?: Event): void {
    event?.stopPropagation();
    if (this.expandedPosts.has(path)) {
      this.expandedPosts.delete(path);
    } else {
      this.expandedPosts.add(path);
    }
  }

  isPostsExpanded(path: string): boolean {
    return this.expandedPosts.has(path);
  }

  /** "Circular dependency: A â†’ B â†’ C â†’ A â€¦" for a Critical Path whose workflows wait for each other. */
  cycleParts(g: DepGroup): RichPart[] {
    return g.cycle ? this.rich('dailyPlan.dependencies.message.cycle', {path: g.cycle}, {path: 'wf'}, ' â†’ ') : [];
  }

  private get pagingList(): DepGroup[] {
    return this.activeGroups;
  }

  get pagingTotal(): number {
    return this.pagingList.length;
  }

  /**
   * Order state of a workflow for the severity check: COMPLETED if its orders completed today and left
   * the workflow; null = the workflow has no order and did not run (Missing).
   */
  private nodeOrderState(n: DepNode): string | null {
    if (n.state === 'none') {
      return n.completed ? 'COMPLETED' : null;
    }
    if (n.failed && n.criticalState) {
      return n.criticalState;
    }
    return normalizeOrderState(n.firstOrderState);
  }

  /**
   * Category of a Critical Path by severity over all workflows in step order (the earliest scheduled
   * order of each workflow): the first Intervention (failed, broken, suspended, blocked, missing order)
   * stops the check and decides; otherwise the first Attention state (waiting, prompting) decides;
   * otherwise the state of the first workflow that still has an order (Routine). If no workflow has an
   * order left and the workflows that matter completed today, the Critical Path is fulfilled (Success).
   */
  groupCategory(g: DepGroup): PathCategory {
    let cat = this.categoryCache.get(g.id);
    if (!cat) {
      let attention: string = null;
      let normal: string = null;
      let completed = false;
      const view = this.getGroupView(g);
      const noOrderAtAll = g.state === 'none' && !view.order.some(n => n.completed);
      if (this.mode === 'timeline' && this.firstSetCompleted(g, view)) {
        // Timeline: fulfilled with the first set of orders, whatever later orders of the day do
        cat = {key: 'success', kind: 'success', state: 'completed'};
        this.categoryCache.set(g.id, cat);
        return cat;
      }
      // Same priority as the Explanation, so chip, status and text always name the same order:
      // 1. the first workflow with a failed, suspended or broken order (any of its orders),
      // 2. the first blocked order, 3. a missing workflow, 4. Attention, 5. Routine, 6. Success.
      // Before, step order decided: a missing step 1 hid a suspended order of step 2 (no "Suspended" chip
      // although the Explanation said "suspended Order at ...").
      const critical = view.order.find(n => n.failed && n.criticalState);
      if (critical) {
        cat = {key: 'change:' + critical.criticalState, kind: 'change', state: critical.criticalState.toLowerCase()};
      }
      let missing = false;
      for (const n of cat ? [] : view.order) {
        const st = this.nodeOrderState(n);
        if (!st) {
          if (noOrderAtAll || view.neededMissing.has(n.path)) {
            missing = true;
          }
          continue;
        }
        if (CHANGE_STATES.includes(st)) {
          cat = {key: 'change:' + st, kind: 'change', state: st.toLowerCase()};
          break;
        }
        if (st === 'COMPLETED') {
          // done: the next workflows decide while they still have orders
          completed = true;
        } else if (ATTENTION_STATES.includes(st)) {
          attention = attention || st;
        } else {
          normal = normal || st;
        }
      }
      if (!cat && missing) {
        cat = {key: 'missing', kind: 'missing', state: null};
      }
      if (!cat && !attention && !normal && completed) {
        cat = {key: 'success', kind: 'success', state: 'completed'};
      }
      if (!cat) {
        const st = attention || normal || 'UNKNOWN';
        cat = {key: 'state:' + st, kind: 'state', state: st.toLowerCase()};
      }
      this.categoryCache.set(g.id, cat);
    }
    return cat;
  }

  /**
   * Caption of a chip or Status label: "Missing Order(s)", otherwise the order state name as in the
   * Workflows view (e.g. "Suspended", "Waiting"); the full explanation is in categoryTooltip().
   */
  categoryLabelKey(cat: PathCategory, count: number): string {
    if (cat.kind === 'missing') {
      return this.plural('dailyPlan.dependencies.category.missing', count);
    }
    if (cat.kind === 'success') {
      return 'dailyPlan.dependencies.category.success';
    }
    return 'dailyPlan.dependencies.orderState.' + cat.state;
  }

  /** Full explanation of a category, e.g. "Order State Change Required: â€¦ is suspended â€¦". */
  categoryTooltip(cat: PathCategory): string {
    if (cat.kind === 'missing' || cat.kind === 'success') {
      return this.translate.instant('dailyPlan.dependencies.category.tooltip.' + cat.kind);
    }
    const state = this.translate.instant('dailyPlan.dependencies.orderState.' + cat.state);
    return this.translate.instant('dailyPlan.dependencies.category.tooltip.' + cat.kind, {state});
  }

  /**
   * Severity of a Critical Path for the Status column: Intervention (failed, broken, suspended, blocked,
   * missing order), Attention (waiting, prompting), Routine (orders on their way) or Success (fulfilled).
   */
  groupSeverity(g: DepGroup): Severity {
    return this.categorySeverity(this.groupCategory(g));
  }

  categorySeverity(cat: PathCategory): Severity {
    if (cat.kind === 'success') {
      return 'success';
    }
    if (cat.kind !== 'state') {
      return 'problem';
    }
    return ATTENTION_STATES.includes(cat.state.toUpperCase()) ? 'attention' : 'normal';
  }

  /** Colour class: orange dashed for missing orders, otherwise JOC's colour of the order state. */
  categoryClass(cat: PathCategory): string {
    return cat.kind === 'missing' ? 'dep-cat-missing' : 'dep-os-' + cat.state;
  }

  /**
   * A Critical Path whose first workflow has no order, while other workflows of it have orders: those
   * orders are stuck and wait for the missing one (action needed), unlike paths without any order.
   */
  missingWithOrders(g: DepGroup): boolean {
    return this.groupCategory(g).kind === 'missing' && g.state !== 'none';
  }

  /** Number for singular/plural in a row: workflows without order, or with an order that needs a state change. */
  categoryCount(g: DepGroup): number {
    const cat = this.groupCategory(g);
    const nodes = g.nodes.map(p => this.model.nodes.get(p)).filter(n => !!n);
    if (cat.kind === 'missing') {
      const needed = this.getGroupView(g).neededMissing.size;
      return needed || nodes.filter(n => n.state === 'none').length;
    }
    if (cat.kind === 'change') {
      return Math.max(1, nodes.filter(n => CHANGE_STATES.includes(this.nodeOrderState(n))).length);
    }
    return 1;
  }

  toggleCategory(key: string): void {
    if (this.selectedCategories.has(key)) {
      this.selectedCategories.delete(key);
    } else {
      this.selectedCategories.add(key);
      // a selected chip shows its Critical Paths: filter and collapse never contradict each other
      this.collapsedCategories.delete(key);
    }
    this.plansFilters.filter.currentPage = 1;
    this.applyFilters();
  }

  clearCategories(): void {
    this.selectedCategories.clear();
    this.plansFilters.filter.currentPage = 1;
    this.applyFilters();
  }

  /**
   * A translated text with object names as separate parts. objects names the parameters that hold
   * workflow paths ('wf') or notice board names ('board'); a parameter may hold a list of names.
   */
  rich(key: string, params: any, objects: Record<string, 'wf' | 'board'>, separator = ', '): RichPart[] {
    const cacheKey = (this.translate?.currentLang || '') + '|' + key + '|' + JSON.stringify(params) + '|' + JSON.stringify(objects) + separator;
    let parts = this.richCache.get(cacheKey);
    if (parts) {
      return parts;
    }
    const values: { t: 'wf' | 'board'; v: string }[] = [];
    const marked = {...params};
    Object.keys(objects).forEach(k => {
      if (params?.[k] === null || params?.[k] === undefined) {
        return;
      }
      const all: string[] = Array.isArray(params[k]) ? params[k] : [params[k]];
      // long lists of names (e.g. thousands of blocked workflows) show the notice limit and "+N more";
      // a circle (separator " â†’ ") is always shown in full
      const list = separator === ', ' && all.length > this.noticeLimit ? all.slice(0, this.noticeLimit) : all;
      marked[k] = list.map(v => {
        values.push({t: objects[k], v});
        return '\u0001' + (values.length - 1) + '\u0001';
      }).join(separator) + (list.length < all.length
        ? ' ' + this.translate.instant('dailyPlan.dependencies.label.moreBoards', {count: all.length - list.length}) : '');
    });
    parts = [];
    String(this.translate.instant(key, marked)).split(/\u0001(\d+)\u0001/).forEach((seg, i) => {
      if (i % 2 === 0) {
        if (seg) {
          parts.push({t: 'text', v: seg});
        }
      } else {
        const o = values[+seg];
        parts.push(o.t === 'wf' ? {t: 'wf', v: this.getFormattedPath(o.v), path: o.v} : {t: 'board', v: this.getFormattedPath(o.v), name: o.v});
      }
    });
    this.richCache.set(cacheKey, parts);
    return parts;
  }

  /** Explanation of a Critical Path with its workflow and notice board names. */
  statusParts(g: DepGroup): RichPart[] {
    const st = this.groupStatus(g);
    return this.rich(st.key, st.params, {name: 'wf', board: 'board'});
  }

  /** Parts cached on the row: the rich() cache key would serialise thousands of names on every check. */
  private rowParts(r: any, build: () => RichPart[]): RichPart[] {
    const key = (this.translate?.currentLang || '') + '|' + this.noticeLimit + '|' + this.isPathDisplay;
    if (r._partsKey !== key) {
      r._partsKey = key;
      r._parts = build();
    }
    return r._parts;
  }

  noteParts(r: DependencyStepNote): RichPart[] {
    return this.rowParts(r, () => this.buildNoteParts(r));
  }

  private buildNoteParts(r: DependencyStepNote): RichPart[] {
    if (r.blockerState) {
      return this.rich(r.later ? 'dailyPlan.dependencies.message.posterCriticalLater' : 'dailyPlan.dependencies.message.posterCritical',
        {blocker: r.blocker, state: this.translate.instant(r.blockerState), blocked: r.blocked}, {blocker: 'wf', blocked: 'wf'});
    }
    return this.rich(this.noteKey(r), {blocker: r.blocker, board: r.board, blocked: r.blocked, count: r.downstream},
      {blocker: 'wf', board: 'board', blocked: 'wf'});
  }

  /** Workflows with a critical order named in a note: up to the notice limit. */
  shownCritical(r: DependencyStepNote): { path: string; state: string }[] {
    const cache = r as any;
    if (cache._critLimit !== this.noticeLimit) {
      cache._critLimit = this.noticeLimit;
      cache._crit = r.critical.slice(0, this.noticeLimit);
    }
    return cache._crit;
  }

  criticalParts(c: { path: string; state: string }): RichPart[] {
    return this.rich('dailyPlan.dependencies.message.blockedCritical', {blocked: c.path, state: this.translate.instant(c.state)}, {blocked: 'wf'});
  }

  headerParts(r: { count: number; boards: string[] }): RichPart[] {
    return this.rowParts(r, () => this.rich('dailyPlan.dependencies.label.receivers', {count: r.count, boards: r.boards}, {boards: 'board'}));
  }

  /** Workflow names for the Critical Path / Starts with columns: up to two names, else the first and "+N". */
  pathParts(paths: string[]): RichPart[] {
    const wf = (p: string): RichPart => ({t: 'wf', v: this.getFormattedPath(p), path: p});
    if (paths.length <= 2) {
      return [].concat(...paths.map((p, i) => i ? [{t: 'text', v: ', '}, wf(p)] : [wf(p)]));
    }
    return [wf(paths[0]), {t: 'text', v: ' +' + (paths.length - 1)}];
  }

  toggleInactive(): void {
    this.showInactive = !this.showInactive;
    this.updatePage();
  }

  private updatePage(): void {
    const list = this.pagingList;
    const pages = Math.max(1, Math.ceil(list.length / this.pageSize));
    if (this.plansFilters.filter.currentPage > pages) {
      this.plansFilters.filter.currentPage = 1;
    }
    const start = (this.plansFilters.filter.currentPage - 1) * this.pageSize;
    this.pagedGroups = list.slice(start, start + this.pageSize);
    this.timelineRows = this.mode === 'timeline' ? this.pagedGroups.map(g => this.timelineRow(g)) : [];
  }

  // ===================================================================== Timeline (JOC-2343)

  /**
   * Every minute: "now" moves on. Running orders cannot end before now and waiting ones cannot start before
   * now, so the estimates of the shown page are recalculated (no new request: the data is the same).
   */
  private tickTimeline(): void {
    this.timelineNow = Date.now();
    this.timelineCache.clear();
    this.updatePage();
    this.cd.markForCheck();
  }

  /** Facts per workflow of the path: first order of the day, history times, average time consumption. */
  /** Time consumption of a workflow (by full path, else by name); undefined if not loaded. */
  private durationsOf(path: string): WorkflowDurations | undefined {
    return this.timeConsumption.get(path) ?? this.timeConsumption.get(nameOf(path));
  }

  /**
   * The first live order of a workflow (earliest planned start), in one pass: with thousands of orders per
   * workflow, looking up and sorting all of them on every recalculation is too slow.
   */
  private firstLiveOrder(n: DepNode): any {
    let first: any = null;
    for (const id of n.orderIds || []) {
      const o: any = this.getOrderDetails(id);
      if (o && (!first || (o.scheduledFor ?? Infinity) < (first.scheduledFor ?? Infinity))) {
        first = o;
      }
    }
    return first;
  }

  /**
   * The first set of orders counts (Andreas): the first completed order of the day (history) is the
   * workflow's order if it is not later than the earliest live order. Then the workflow is completed for the
   * Timeline, also when later orders of the day exist.
   */
  private firstOrderDone(n: DepNode, first: any): boolean {
    const done = this.historyTimes.get(n.path)?.done ?? null;
    const liveAt = typeof first?.scheduledFor === 'number' ? first.scheduledFor : null;
    return !!done && (!first || liveAt === null || (done.planned ?? done.start ?? Infinity) <= liveAt);
  }

  /**
   * Timeline: the Critical Path is fulfilled with its first set of orders - every workflow it needs completed
   * its first order of the day. The status chips of the Timeline count such a path as completed, like its
   * row; before, the chips came from the live orders only and showed e.g. "Scheduled" for new orders added
   * after the first run (Gitesh, JOC-2343). Same rules as the timing (workflowFacts, computePathTiming).
   */
  private firstSetCompleted(g: DepGroup, v: GroupView): boolean {
    const noOrderAtAll = g.state === 'none' && !v.order.some(n => n.completed);
    if (noOrderAtAll) {
      return false;
    }
    let rows = 0;
    for (const n of v.order) {
      const first = this.firstLiveOrder(n);
      if (!first && !n.completed && !this.historyTimes.get(n.path)?.done) {
        if (v.neededMissing.has(n.path)) {
          return false;
        }
        // a workflow the path does not need (no row in the Timeline)
        continue;
      }
      rows++;
      if (!(this.firstOrderDone(n, first) || (!first && n.completed))) {
        return false;
      }
    }
    return rows > 0;
  }

  private workflowFacts(g: DepGroup): Map<string, WorkflowFacts> {
    const v = this.getGroupView(g);
    const facts = new Map<string, WorkflowFacts>();
    const noOrderAtAll = g.state === 'none' && !v.order.some(n => n.completed);
    v.order.forEach(n => {
      const first = this.firstLiveOrder(n);
      const avgMs = this.durationsOf(n.path)?.avgMs ?? null;
      const neededMissing = v.neededMissing.has(n.path) || noOrderAtAll;
      // The first set of orders counts: the first order of the Plan day is the earlier one of the first
      // completed order (history) and the earliest live order. If it completed, the workflow is completed
      // for the Timeline, even if later orders of the day exist (e.g. planned after midnight); before, the
      // later live order was taken and combined with the start from the history (Andreas: 13 h 45 min).
      const done = this.historyTimes.get(n.path)?.done ?? null;
      const liveAt = typeof first?.scheduledFor === 'number' ? first.scheduledFor : null;
      if (this.firstOrderDone(n, first)) {
        facts.set(n.path, {
          avgMs, state: 'FINISHED', orderId: null, completed: true,
          scheduledFor: done.planned, startedAt: done.start, endedAt: done.end, neededMissing
        });
        return;
      }
      facts.set(n.path, {
        avgMs,
        // a path without any order: every workflow is listed (as missing), as in the Dependencies view
        state: first ? String(first.state?._text || first.state || '') : null,
        orderId: first?.orderId ?? null,
        completed: !first && n.completed,
        scheduledFor: liveAt,
        // the start of this order (running), not of another order of the day
        startedAt: first ? (this.historyTimes.get(n.path)?.started.get(first.orderId) ?? null) : null,
        endedAt: null,
        neededMissing
      });
    });
    return facts;
  }

  /** Timing of a Critical Path (and the plan for its target), cached per response. */
  private timelineOf(g: DepGroup): { timing: PathTiming; plan: TargetPlan | null } {
    let c = this.timelineCache.get(g.id);
    if (!c) {
      const v = this.getGroupView(g);
      const facts = this.workflowFacts(g);
      const timing = computePathTiming(v.order, v.levels, g.edges, facts, this.timelineNow);
      const target = this.timelineTargets.get(g.id);
      const plan = target !== undefined ? planForTarget(v.order, v.levels, g.edges, facts, timing, target, this.timelineNow) : null;
      c = {timing, plan};
      this.timelineCache.set(g.id, c);
    }
    return c;
  }

  private timelineRow(g: DepGroup): TimelineRow {
    const v = this.getGroupView(g);
    const {timing, plan} = this.timelineOf(g);
    const names = new Map<string, string>();
    const stateClass = new Map<string, string>();
    const reasonKey = new Map<string, string>();
    const orderCount = new Map<string, number>();
    const durations = new Map<string, WorkflowDurations>();
    let statsLoaded = true;
    v.order.forEach(n => {
      names.set(n.path, this.getFormattedPath(n.path));
      // the first order of the day completed (later orders may exist): shown as completed, as it is timed
      const firstDone = timing.workflows.get(n.path)?.status === 'completed' && n.state !== 'none';
      stateClass.set(n.path, firstDone ? 'completed' : this.stateClass(n));
      reasonKey.set(n.path, firstDone ? 'dailyPlan.dependencies.orderState.completed' : this.stateLabelKey(n));
      orderCount.set(n.path, (n.orderIds || []).length);
      const du = this.durationsOf(n.path);
      if (du) {
        durations.set(n.path, du);
      } else {
        statsLoaded = false;
      }
    });
    const ends = g.ends.length ? g.ends : g.nodes;
    return {
      id: g.id,
      title: this.getFormattedPath(ends[0]),
      more: ends.length - 1,
      startsWith: (g.starts.length ? g.starts : g.nodes).map(p => this.getFormattedPath(p)).join(', '),
      severity: this.groupSeverity(g),
      timing, plan,
      target: this.timelineTargets.get(g.id) ?? null,
      names, stateClass, reasonKey, orderCount, durations, statsLoaded
    };
  }

  /**
   * Target completion "hh:mm[:ss]" on the selected Plan day; "24:00[:00]" is the end of the Plan day.
   * The target always refers to the selected Plan day: a time in the past cannot be met, the Timeline shows
   * "cannot be met" with the earliest possible completion, and "Modify start times" moves the Orders to their
   * earliest start. Before, a target in the past was moved to the next day, and the Orders got start times on
   * the next day while they belong to the selected Plan day (Gitesh, JOC-2343).
   */
  setTimelineTarget(e: { id: string; time: string }): void {
    const g = this.model?.groups.find(x => x.id === e.id);
    if (!g) {
      return;
    }
    // hh:mm or hh:mm:ss; hour 24 rolls over to midnight at the end of the Plan day
    const [h, m, sec] = e.time.split(':').map(Number);
    const day = new Date(this.selectedDate);
    day.setHours(h, m, sec || 0, 0);
    this.timelineTargets.set(g.id, day.getTime());
    this.timelineCache.delete(g.id);
    this.updatePage();
    this.cd.markForCheck();
  }

  clearTimelineTarget(id: string): void {
    this.timelineTargets.delete(id);
    this.timelineCache.delete(id);
    this.updatePage();
    this.cd.markForCheck();
  }

  /** formats a time in the user's time zone */
  /**
   * Time format of the Timeline: the time part of the user's date format (profile), always with seconds -
   * executions often take seconds only, so start and end would otherwise show the same time
   * (e.g. "HH:mm:ss" or "hh:mm:ss A"). The axis of the Gantt chart uses the same format without seconds.
   */
  private timelineTimeFormat(withSeconds: boolean): string {
    const m = /(H{1,2}|h{1,2}):mm(:ss)?(\s*[aA])?/.exec(String(this.preferences?.dateFormat || ''));
    const hours = m ? m[1] : 'HH';
    const ampm = m && m[3] ? m[3] : '';
    return hours + ':mm' + (withSeconds ? ':ss' : '') + ampm;
  }

  formatTimelineTime = (ms: number): string =>
    this.coreService.getDateByFormat(new Date(ms), this.preferences?.zone, this.timelineTimeFormat(true));
  formatTimelineAxis = (ms: number): string =>
    this.coreService.getDateByFormat(new Date(ms), this.preferences?.zone, this.timelineTimeFormat(false));

  /** Permission to modify Order start times: the same as "Set start time" in the Daily Plan. */
  get canModifyStartTimes(): boolean {
    return !!this.permission?.currentController?.orders?.modify;
  }

  /**
   * "Modify start times" (confirmed in the Timeline list): moves the Orders of the plan for the target
   * to their latest start, or - if the target cannot be met - to their earliest start. daily_plan/orders/modify sets ONE start time for all Orders of a request, so the
   * Orders are grouped by their new start time (one request per time). Cyclic Orders are not moved (they
   * would need a cycle). stickDailyPlanDate keeps the Orders in the selected Plan day, also for a target
   * after midnight. Modified Orders may get new IDs (response: old ID -> new ID), so the view is reloaded.
   */
  applyTimelinePlan(e: { id: string; comments: any }): void {
    const id = e.id;
    const g = this.model?.groups.find(x => x.id === id);
    const plan = g ? this.timelineOf(g).plan : null;
    if (!plan || !this.canModifyStartTimes) {
      return;
    }
    const byTime = new Map<string, string[]>();
    plan.entries.filter(e => e.move && e.orderId && e.newStart !== null).forEach(e => {
      const order: any = this.getOrderDetails(e.orderId);
      if (order?.cyclicOrder) {
        return;
      }
      // the start of the plan: latest start (target) or earliest start (target cannot be met); a start
      // within the next minute is sent as "now" (an exact time could already be in the past)
      const when = e.newStart <= Date.now() + 60000 ? 'now'
        : this.coreService.getDateByFormat(new Date(e.newStart), this.preferences?.zone, 'YYYY-MM-DD HH:mm:ss');
      byTime.set(when, [...(byTime.get(when) || []), e.orderId]);
    });
    if (byTime.size === 0) {
      return;
    }
    // the audit log comment was entered in the confirmation dialog (same fields as in the other dialogs)
    const auditLog: any = {};
    if (e.comments) {
      this.coreService.getAuditLogObj(e.comments, auditLog);
    }
    this.modifyStartTimes(byTime, auditLog);
  }

  /**
   * The confirmation dialog shows the audit log fields if the profile asks for comments or logging is
   * enforced for the session (as the other dialogs); app-audit-log-input itself makes them required then.
   */
  get timelineAuditLog(): boolean {
    return sessionStorage['$SOS$FORCELOGING'] === 'true' || !!this.preferences?.auditLog;
  }

  private modifyStartTimes(byTime: Map<string, string[]>, auditLog: any): void {
    const requests = Array.from(byTime.entries()).map(([scheduledFor, orderIds]) =>
      this.coreService.post('daily_plan/orders/modify', {
        controllerId: this.schedulerId,
        orderIds,
        scheduledFor,
        timeZone: this.preferences?.zone,
        stickDailyPlanDate: true,
        auditLog
      }).pipe(catchError(err => {
        // the error is reported by the request handling; the other requests continue
        console.warn('[Timeline] daily_plan/orders/modify failed for', orderIds, err);
        return of(null);
      })));
    forkJoin(requests).subscribe(() => {
      // Orders may have new IDs and new start times: reload now and - as the Daily Plan replaces the Orders
      // asynchronously - again after a few seconds, without waiting for the 30 s interval of event reloads
      this.loadAdditionaSnapshotlData();
      this.modifyReloadTimers.forEach(t => clearTimeout(t));
      const day = this.coreService.getStringDate(this.selectedDate);
      this.modifyReloadTimers = MODIFY_RELOAD_MS.map(ms => setTimeout(() => {
        if (this.coreService.getStringDate(this.selectedDate) === day) {
          this.loadAdditionaSnapshotlData();
        }
      }, ms));
      this.cd.markForCheck();
    });
  }

  /** orders side panel for a workflow of the Timeline list */
  showTimelineOrders(path: string): void {
    const n = this.model?.nodes.get(path);
    if (n && (n.orderIds || []).length > 0) {
      this.showOrders(n);
    }
  }

  /** opened Critical Paths, shared with the Timeline list */
  get expandedIds(): Set<string> {
    return this.expandedGroups;
  }

  toggleTimelineRow(id: string): void {
    const g = this.model?.groups.find(x => x.id === id);
    if (g) {
      this.toggleGroup(g);
      if (this.isExpanded(g)) {
        this.loadOpenedStatistics(this.coreService.getStringDate(this.selectedDate));
      }
    }
  }

  /** Workflow path that identifies a Critical Path when switching views. */
  private pathKey(g: DepGroup): string {
    return (g.ends.length ? g.ends : g.nodes)[0];
  }

  /** Switch to the other view for this Critical Path. */
  emitSwitchView(groupId: string, view: 'dependencies' | 'timeline'): void {
    const g = this.model?.groups.find(x => x.id === groupId);
    if (g) {
      this.switchView.emit({view, path: this.pathKey(g)});
    }
  }

  /**
   * Opens the Critical Path of a workflow: makes it visible (search and filters cleared, collapsed chip
   * opened, page selected) and expands it. Used when switching from the other view; later also from the
   * Workflows view.
   */
  openCriticalPath(workflowPath: string): boolean {
    const g = this.model?.groupOf.get(workflowPath);
    if (!g) {
      return false;
    }
    if (this.searchValue) {
      this.clearSearch();
    }
    this.selectedCategories.clear();
    const key = this.groupCategory(g).key;
    // the user asked for this path: open its chip if it was collapsed by hand
    this.collapsedCategories.delete(key);
    this.applyFilters();
    const index = this.pagingList.findIndex(x => x.id === g.id);
    if (index >= 0) {
      this.plansFilters.filter.currentPage = Math.floor(index / this.pageSize) + 1;
      this.updatePage();
    }
    if (!this.isExpanded(g)) {
      this.toggleGroup(g);
    }
    this.loadOpenedStatistics(this.coreService.getStringDate(this.selectedDate));
    this.cd.markForCheck();
    this.scrollToCriticalPath(g.id);
    return true;
  }


  private scrollToCriticalPath(id: string): void {
    setTimeout(() => requestAnimationFrame(() => {
      const list: HTMLElement | null = this.hostEl.nativeElement.querySelector('.dep-list');
      if (!list) {
        return;
      }
      const row = Array.from(list.querySelectorAll<HTMLElement>('[data-cp-id]')).find(el => el.dataset['cpId'] === id);
      if (!row) {
        return;
      }
      const head = Array.from(list.querySelectorAll<HTMLElement>('.tl-head, .dep-head'))
        .find(el => getComputedStyle(el).position === 'sticky');
      const offset = head ? head.offsetHeight : 0;
      const top = list.scrollTop + row.getBoundingClientRect().top - list.getBoundingClientRect().top - offset;
      list.scrollTo({top: Math.max(0, top), behavior: 'smooth'});
    }));
  }

  private applyFocus(): void {
    const path = this.pendingFocus;
    this.pendingFocus = null;
    if (path) {
      this.openCriticalPath(path);
    }
  }

  onPageIndexChange(newPage: number): void {
    this.plansFilters.filter.currentPage = newPage;
    this.updatePage();
  }

  pageSizeChange(newSize: number): void {
    this.pageSize = newSize;
    this.plansFilters.filter.entryPerPage = newSize;
    this.updatePage();
  }

  // ===================================================================== groups and chains

  isExpanded(g: DepGroup): boolean {
    return this.expandedGroups.has(g.id);
  }

  toggleGroup(g: DepGroup): void {
    if (this.expandedGroups.has(g.id)) {
      this.expandedGroups.delete(g.id);
      this.stepLimits.delete(g.id);
      this.renderedSteps.delete(g.id);
    } else {
      this.expandedGroups.add(g.id);
    }
  }

  openFold(groupId: string, fold: DependencyStepFold): void {
    this.openedFolds.add(groupId + '|' + fold.key);
    this.groupViews.delete(groupId);
  }

  /** A Critical Path is named after the workflow(s) everything leads to. */
  groupTitle(g: DepGroup): string {
    return this.shortList(g.ends.length ? g.ends : g.nodes);
  }

  groupStart(g: DepGroup): string {
    return this.shortList(g.starts.length ? g.starts : g.nodes);
  }

  /** Uses the same name rule as everywhere else in the view (display folders setting). */
  private shortList(paths: string[]): string {
    const name = (p: string) => this.getFormattedPath(p);
    return paths.length <= 2 ? paths.map(name).join(', ') : `${name(paths[0])} +${paths.length - 1}`;
  }

  /** Translation key with a singular variant ("...One") for a count of 1 (issue: plurals). */
  plural(key: string, count: number): string {
    return count === 1 ? key + 'One' : key;
  }

  /** Key of the note above a blocked step: no workflows after it, one, or several. */
  noteKey(r: DependencyStepNote): string {
    const base = 'dailyPlan.dependencies.message.' + r.blockType + (r.later ? 'Later' : '');
    if (r.blocked.length > 1) {
      return base + 'Many';
    }
    return r.downstream === 0 ? base + 'None' : this.plural(base, r.downstream);
  }

  /** Names of the blocked workflows for the note, e.g. "w_seg_3, w_seg_4". */
  noteBlocked(r: DependencyStepNote): string {
    return r.blocked.map(p => this.getFormattedPath(p)).join(', ');
  }

  /** Progress strip: one segment per workflow up to STRIP_SEGMENT_LIMIT, then one part per state. */
  isCompactStrip(g: DepGroup): boolean {
    return g.nodes.length > STRIP_SEGMENT_LIMIT;
  }

  stripParts(g: DepGroup): { state: string; count: number }[] {
    const v = this.getGroupView(g);
    if (!v.stripParts) {
      const counts: Record<string, number> = {};
      v.order.forEach(n => {
        const st = this.stateClass(n);
        counts[st] = (counts[st] || 0) + 1;
      });
      v.stripParts = STRIP_STATES.filter(st => counts[st] > 0).map(st => ({state: st, count: counts[st]}));
    }
    return v.stripParts;
  }

  healthKey(g: DepGroup): string {
    return 'dailyPlan.dependencies.health.' + this.groupStatus(g).health;
  }

  /** Workflows of the group in chain order, for the progress strip. */
  groupOrder(g: DepGroup): DepNode[] {
    return this.getGroupView(g).order;
  }

  /** typed loosely for the template, which switches on row.kind */
  chainRows(g: DepGroup): any[] {
    return this.groupRows(g);
  }

  /**
   * The rows rendered for an opened Critical Path: the first STEP_PAGE steps (with their branch headers
   * and notes), more on request. With a search the list reaches at least to the first matching step.
   */
  shownRows(g: DepGroup): any[] {
    const v = this.getGroupView(g);
    const rows = this.groupRows(g);
    let target = this.stepLimits.get(g.id) || STEP_PAGE;
    if (this.searchText) {
      const firstMatch = v.order.findIndex(n => n.searchText.includes(this.searchText));
      target = Math.max(target, firstMatch + 1);
    }
    // steps beyond the first page are added in portions (RENDER_CHUNK), never thousands at once
    let rendered = Math.max(STEP_PAGE, this.renderedSteps.get(g.id) || 0);
    if (rendered > target) {
      // fewer steps now (search cleared): a later search grows in portions again
      rendered = Math.max(STEP_PAGE, target);
      this.renderedSteps.set(g.id, rendered);
    }
    const limit = Math.min(target, rendered);
    if (target > rendered && rendered < this.stepTotal(g)) {
      this.scheduleRender(g.id, target);
    }
    if (!v.shownRows || v.shownLimit !== limit) {
      let steps = 0;
      let end = rows.length;
      for (let i = 0; i < rows.length; i++) {
        if (rows[i].kind === 'step' || rows[i].kind === 'fold') {
          if (steps === limit) {
            end = i;
            break;
          }
          steps++;
        }
      }
      v.shownRows = end === rows.length ? rows : rows.slice(0, end);
      v.shownLimit = limit;
      v.shownSteps = Math.min(steps, limit);
    }
    return v.shownRows;
  }

  /** Number of step rows (steps and folded runs) of an opened Critical Path. */
  private stepTotal(g: DepGroup): number {
    const v = this.getGroupView(g);
    if (v.stepCount === undefined) {
      v.stepCount = this.groupRows(g).filter(r => r.kind === 'step' || r.kind === 'fold').length;
    }
    return v.stepCount;
  }

  /** Steps of an opened Critical Path that are not rendered yet. */
  hiddenStepCount(g: DepGroup): number {
    const v = this.getGroupView(g);
    const total = this.stepTotal(g);
    this.shownRows(g);
    return total - v.shownSteps;
  }

  /** The step list grows to its limit in portions: one portion per browser task. */
  private scheduleRender(id: string, target: number): void {
    if (this.renderTimer) {
      return;
    }
    this.renderTimer = setTimeout(() => {
      this.renderTimer = null;
      if (!this.expandedGroups.has(id)) {
        return;
      }
      const rendered = Math.max(STEP_PAGE, this.renderedSteps.get(id) || 0);
      this.renderedSteps.set(id, Math.min(target, rendered + RENDER_CHUNK));
      // the next portion is scheduled by shownRows() during this change detection, if steps are left
      this.cd.markForCheck();
    });
  }

  /** Renders the next STEP_PAGE steps, or all (all = true; added in portions, see RENDER_CHUNK). */
  showMoreSteps(g: DepGroup, all = false, event?: Event): void {
    event?.stopPropagation();
    const v = this.getGroupView(g);
    // one page after the steps shown now (also while "Show all" is still adding portions)
    const target = all ? Number.MAX_SAFE_INTEGER : (v.shownSteps || STEP_PAGE) + STEP_PAGE;
    this.stepLimits.set(g.id, target);
    if (!all) {
      // one more page is rendered at once (cheap); "Show all" grows in portions
      this.renderedSteps.set(g.id, Math.max(this.renderedSteps.get(g.id) || 0, target));
    }
    v.shownRows = undefined;
  }

  /** Workflows in the rendered rows (a folded run counts with all its workflows). */
  shownWorkflowCount(g: DepGroup): number {
    return this.shownRows(g).reduce((sum, r) => sum + (r.kind === 'step' ? 1 : r.kind === 'fold' ? r.count : 0), 0);
  }

  /** Number of steps the "more" button adds. */
  nextStepCount(g: DepGroup): number {
    return Math.min(STEP_PAGE, this.hiddenStepCount(g));
  }

  isBlockedStep(g: DepGroup, node: DepNode): boolean {
    const v = this.getGroupView(g);
    return v.blockedNames.has(node.path);
  }

  /** Health and status text of a Critical Path (cached until the next response). */
  groupStatus(g: DepGroup): PathStatus {
    let st = this.statusCache.get(g.id);
    if (!st) {
      st = this.computeGroupStatus(g, this.getGroupView(g));
      this.statusCache.set(g.id, st);
    }
    return st;
  }

  private computeGroupStatus(g: DepGroup, v: GroupView): PathStatus {
    const status = (health: PathHealth, key: string, params: any = {}): PathStatus =>
      ({health, key: 'dailyPlan.dependencies.status.' + key, params, blockType: v.blockType});
    if (g.failed) {
      const failed = v.order.find(n => n.failed);
      return status('intervention', this.criticalKey(failed), {name: failed?.path});
    }
    const blocked = v.order.find(n => this.nodeOrderState(n) === 'BLOCKED');
    if (blocked) {
      return status('intervention', 'blocked', {name: blocked.path});
    }
    const later = v.blockLater ? 'Later' : '';
    const many = v.blockedNames.size > 1 ? 'Many' : '';
    if (v.blockType === 'noOrder') {
      return status('intervention', 'noOrder' + later + many, {
        blockedCount: v.blockedNames.size,
        name: v.blocker, blockerStage: v.blockerStage, stage: v.blockedStage
      });
    }
    if (v.blockType === 'noPoster') {
      return status('intervention', 'noPoster' + later + many, {
        name: v.blockedName, board: v.blockerBoard, blockedCount: v.blockedNames.size
      });
    }
    if (g.state === 'action') {
      const count = v.order.filter(n => n.state === 'action').length;
      return status('intervention', count === 1 ? 'actionRequiredOne' : 'actionRequired', {count});
    }
    const completed = v.order.filter(n => n.completed).length;
    if (g.state === 'none' && completed === 0) {
      return status('inactive', 'noOrders');
    }
    // a workflow without order later in the path: its notices are never posted or consumed
    const missing = v.order.find(n => v.neededMissing.has(n.path));
    if (missing) {
      return status('intervention', 'missingLater', {name: missing.path, stage: v.levels.get(missing.path) + 1});
    }
    // all orders completed today: the Critical Path is fulfilled
    if (this.groupCategory(g).kind === 'success') {
      return status('success', completed === 1 ? 'completedOne' : 'completed', {count: completed, total: v.order.length});
    }
    const expecting = v.order.filter(n => n.state === 'expecting').length;
    if (expecting === 0 && g.edges.length > 0 && g.postedEdges === g.edges.length) {
      return status('ok', 'allPosted');
    }
    if (expecting > 0) {
      return status('waiting', expecting === 1 ? 'expectingOne' : 'expecting', {count: expecting});
    }
    return status('waiting', 'pending');
  }

  isSearchMatch(node: DepNode): boolean {
    return !!this.searchText && node.searchText.includes(this.searchText);
  }

  showOrders(node: DepNode): void {
    this.sideBarPath = node.path;
    this.buildOrdersHtml(node.orderIds);
  }

  /**
   * The side panel showed a copy of the orders from the moment it was opened; changes (a finished order,
   * an order suspended from the panel) were never reflected. With every new response it now shows the
   * current orders of the same workflow; it stays open, also when no order is left.
   */
  private refreshSideBar(): void {
    if (!this.sideBar.isVisible || !this.sideBarPath) {
      return;
    }
    const node = this.model?.nodes.get(this.sideBarPath);
    this.sideBar.orders = (node?.orderIds || []).map(id => this.getOrderDetails(id)).filter(Boolean);
  }

  /** Reason text from the same order state as the dot: "Blocked Order", "Waiting", "Missing Order" â€¦ */
  stateLabelKey(node: DepNode): string {
    const st = this.nodeOrderState(node);
    if (!st) {
      return 'dailyPlan.dependencies.state.none';
    }
    if (CHANGE_STATES.includes(st)) {
      return 'dailyPlan.dependencies.state.' + st.toLowerCase();
    }
    return 'dailyPlan.dependencies.orderState.' + st.toLowerCase();
  }

  /**
   * Colour class of a workflow. Red is reserved for errors (failed and broken orders); a suspended
   * order needs attention but is no error, so it uses the orange of "Action required".
   */
  stateClass(node: DepNode): string {
    const st = this.nodeOrderState(node);
    return st ? st.toLowerCase() : 'missing';
  }

  /** Tooltip text of a strip part. */
  stripStateKey(state: string): string {
    return state === 'missing' ? 'dailyPlan.dependencies.state.none' : 'dailyPlan.dependencies.orderState.' + state;
  }

  /**
   * Object-type icons in front of names, as in the tree of the Configuration view.
   * Please check the Notice Board class against the Configuration tree.
   */
  readonly workflowIcon = 'icon icon-workflows-icon';

  /**
   * Predicate in front of a Notice Board in the "Receives Notice" column. The state of the notice
   * comes first ("Notice posted:"), so the line never starts with "expects" for a notice that exists.
   */
  receiveKey(w: { kind: string; boardState: BoardState }): string {
    const base = 'dailyPlan.dependencies.label.';
    if (w.boardState === 'posted') {
      return base + 'noticePosted';
    }
    if (w.boardState === 'announced') {
      return base + 'noticeAnnounced';
    }
    return base + (w.kind === 'consume' ? 'consumesFrom' : 'waitsForBoard');
  }

  /** 'failed', 'suspended' or 'broken' for a workflow with a critical order (same colour for all). */
  private criticalKey(node: DepNode | undefined): string {
    return (node?.criticalState || 'FAILED').toLowerCase();
  }

  boardStateKey(state: BoardState): string {
    return 'dailyPlan.dependencies.boardState.' + state;
  }

  private getGroupView(g: DepGroup): GroupView {
    let v = this.groupViews.get(g.id);
    if (!v) {
      v = this.buildGroupView(g);
      this.groupViews.set(g.id, v);
    }
    return v;
  }

  /**
   * Orders the workflows of a group by stage (longest path from the start) and builds the
   * rows of the step list: receivers of the same notice are indented under their poster,
   * the first workflow that waits for a workflow without order is marked, and long
   * uniform runs are folded.
   */
  private buildGroupView(g: DepGroup): GroupView {
    const levels = computeLevels(g.nodes, g.edges);
    const order = g.nodes.map(p => this.model.nodes.get(p))
      .sort((a, b) => (levels.get(a.path) - levels.get(b.path)) || a.path.localeCompare(b.path));
    const inGroup = new Set(g.nodes);
    const incoming = (p: string) => (this.model.incoming.get(p) || []).filter(e => inGroup.has(e.from));

    // first waiting workflow whose notice will not come: the posting workflow has no order in
    // this Plan (or a failed order), or no workflow posts the notice at all
    let blockType: BlockType | null = null;
    let blocker: string | null = null;
    let blockerBoard: string | null = null;
    let blockedName: string | null = null;
    let blockedStage = 0;
    let blockerStage = 0;
    let blockLater = false;
    // Every workflow with orders is checked, not only those whose orders already wait:
    // a planned order will wait as well once it reaches the notice instruction.
    // A notice that is already posted (e.g. manually) fulfils the dependency.
    const causes = new Map<string, BlockCause | null>();
    order.forEach(n => causes.set(n.path, n.state === 'none' ? null : this.blockCause(n, inGroup, incoming)));
    const neededMissing = new Set<string>();
    // a workflow without order is needed (Missing) if a workflow with orders requires its notice, or if
    // it receives a notice from a workflow that has orders or completed today; completed ones never are
    const ran = (p: string) => {
      const x = this.model.nodes.get(p);
      return !!x && (x.state !== 'none' || x.completed);
    };
    const missingNode = (p: string) => {
      const x = this.model.nodes.get(p);
      return !!x && x.state === 'none' && !x.completed;
    };
    causes.forEach(c => c?.type === 'noOrder' && c.posters.forEach(p => missingNode(p) && neededMissing.add(p)));
    order.filter(n => missingNode(n.path) && incoming(n.path).some(e => ran(e.from)))
      .forEach(n => neededMissing.add(n.path));
    for (const n of order) {
      const cause = causes.get(n.path);
      if (cause) {
        blockType = cause.type;
        blocker = cause.blocker;
        blockerBoard = cause.board;
        blockedName = n.path;
        blockedStage = levels.get(n.path) + 1;
        blockerStage = blocker && levels.has(blocker) ? levels.get(blocker) + 1 : 0;
        break;
      }
    }

    // every workflow with orders that is blocked by the same cause: it depends on the same posting
    // workflow without order, or on the same notice that nobody posts
    const blockedNodes = !blockType ? [] : order.filter(n => {
      const c = causes.get(n.path);
      return !!c && c.type === blockType && (blockType === 'noOrder' ? c.posters.has(blocker) : c.boards.has(blockerBoard));
    });
    const blockedNames = new Set(blockedNodes.map(n => n.path));
    // "waits" as soon as one of them already waits, otherwise "will wait"
    blockLater = blockedNodes.length > 0 && !blockedNodes.some(n => n.state === 'expecting');
    return {order, rows: null, blockedNodes, blockedStage, blockerStage, blockType, blockLater, blocker, blockerBoard, blockedName,
      blockedNames, levels, neededMissing};
  }

  /** Rows of the step list of an opened Critical Path (built once per response). */
  private groupRows(g: DepGroup): DependencyChainRow[] {
    const v = this.getGroupView(g);
    if (v.rows) {
      return v.rows;
    }
    const {order, levels, blockType, blockLater, blocker, blockerBoard, blockedName, blockedNodes, blockedNames} = v;
    const inGroup = new Set(g.nodes);
    const incoming = (p: string) => (this.model.incoming.get(p) || []).filter(e => inGroup.has(e.from));
    // per posting workflow once: its receivers and the boards they receive (a trigger can have thousands
    // of receivers; computing this per receiver was quadratic)
    const succCache = new Map<string, { receivers: Set<string>; boards: string[] }>();
    const succ = (p: string) => {
      let x = succCache.get(p);
      if (!x) {
        const out = (this.model.outgoing.get(p) || []).filter(e => inGroup.has(e.to));
        x = {receivers: new Set(out.map(e => e.to)), boards: Array.from(new Set(out.map(e => e.board)))};
        succCache.set(p, x);
      }
      return x;
    };
    // workflows after the blocked ones, in one walk from all of them
    let downstream = 0;
    if (blockedNodes.length > 0) {
      const seen = new Set<string>(blockedNames);
      let frontier = blockedNodes.map(n => n.path);
      while (frontier.length) {
        const next: string[] = [];
        frontier.forEach(p => (this.model.outgoing.get(p) || []).forEach(e => {
          if (!seen.has(e.to)) {
            seen.add(e.to);
            next.push(e.to);
          }
        }));
        downstream += next.length;
        frontier = next;
      }
    }

    const steps: DependencyChainRow[] = [];
    const headerDone = new Set<string>();
    let lastStage = -1;
    for (const n of order) {
      const stage = levels.get(n.path) + 1;
      const ins = incoming(n.path);
      const parent = ins[0]?.from;
      let indent = 0;
      if (parent && succ(parent).receivers.size > 1 && !g.cycle) {
        indent = 1;
        if (!headerDone.has(parent)) {
          headerDone.add(parent);
          steps.push({kind: 'header', count: succ(parent).receivers.size, boards: succ(parent).boards});
        }
      }
      if (n.path === blockedName && blockType) {
        steps.push({
          kind: 'note',
          blockType,
          later: blockLater,
          blocker,
          board: blockerBoard,
          blocked: blockedNodes.map(b => b.path),
          critical: blockedNodes.filter(b => b.failed).map(b => ({path: b.path, state: b.criticalState || 'FAILED'})),
          blockerState: blockType === 'noOrder' && blocker && this.model.nodes.get(blocker)?.failed
            ? (this.model.nodes.get(blocker).criticalState || 'FAILED') : null,
          downstream
        });
      }
      const check = checkConditions(this.model, n);
      const needed = new Set(check ? check.boards : []);
      const optional = (b: string) => !!check && !needed.has(b) && n.conditions.some(c => c.expr && exprHasOr(c.expr));
      steps.push({
        kind: 'step',
        node: n,
        stage,
        showStage: stage !== lastStage,
        indent,
        posts: (() => {
          const boards = new Set(succ(n.path).boards);
          return n.postNotices.filter(b => boards.has(b));
        })(),
        waits: [
          ...ins.map(e => ({
            board: e.board,
            from: e.from,
            kind: e.kind,
            boardState: e.boardState,
            fromState: this.model.nodes.get(e.from).state,
            unmatched: false,
            optional: optional(e.board)
          })),
          ...n.unmatchedNotices.map(b => ({
            board: b,
            from: null,
            kind: n.consumeNotices.includes(b) && !n.expectNotices.includes(b) ? 'consume' : 'expect',
            // the real state: a notice nobody posts can be posted by hand (then it is no longer offered for
            // posting, e.g. a completed Critical Path whose notices were posted manually)
            boardState: dayBoardState(this.model, b),
            fromState: 'none' as DepState,
            unmatched: true,
            optional: optional(b)
          }))
        ],
        conditions: check ? null : [],
        blocked: blockedNames.has(n.path)
      });
      lastStage = stage;
    }
    // "Post Notice": one checkbox per board in this Critical Path, at its first line in step order, and
    // only while no notice is posted for the day (a board appears in many lines)
    const offered = new Set<string>();
    steps.forEach((r: any) => r.kind === 'step' && r.waits.forEach((w: any) => {
      w.canPost = w.boardState !== 'posted' && !offered.has(w.board);
      if (w.canPost) {
        offered.add(w.board);
      }
    }));
    v.rows = this.foldRuns(g.id, steps);
    return v.rows;
  }

  /**
   * Why a workflow with orders cannot complete, or null. With notice conditions from the API (&& / ||)
   * a workflow is blocked only if one of its conditions cannot be met; without them every expected
   * notice is required (flat lists, as before).
   */
  private blockCause(n: DepNode, inGroup: Set<string>, incoming: (p: string) => DepEdge[]): BlockCause | null {
    const check = checkConditions(this.model, n);
    if (check) {
      if (!check.failing.length) {
        return null;
      }
      const posterOf = (b: string) => (this.model.posters.get(b) || []).filter(p => p !== n.path);
      const posters = new Set<string>([].concat(...check.boards.map(posterOf)));
      const withPoster = check.boards.find(b => posterOf(b).some(p => inGroup.has(p))) || check.boards.find(b => posterOf(b).length > 0);
      if (withPoster) {
        const candidates = posterOf(withPoster);
        return {type: 'noOrder', blocker: candidates.find(p => inGroup.has(p)) || candidates[0], board: withPoster,
          posters, boards: new Set(check.boards)};
      }
      return {type: 'noPoster', blocker: null, board: check.boards[0], posters, boards: new Set(check.boards)};
    }
    const bad = incoming(n.path).filter(e => {
      const from = this.model.nodes.get(e.from);
      // a posting workflow that completed today delivered its notice (it may have been consumed already)
      return e.boardState !== 'posted' && !from.completed && (from.state === 'none' || from.failed);
    });
    if (bad.length) {
      return {type: 'noOrder', blocker: bad[0].from, board: bad[0].board,
        posters: new Set(bad.map(e => e.from)), boards: new Set(bad.map(e => e.board))};
    }
    const unposted = n.unmatchedNotices.filter(b => dayBoardState(this.model, b) !== 'posted');
    if (unposted.length) {
      return {type: 'noPoster', blocker: null, board: unposted[0], posters: new Set(), boards: new Set(unposted)};
    }
    return null;
  }

  /** A condition as display tokens; brackets only where an alternative is part of an &&. */
  private conditionTokens(expr: NoticeExpr, selfPath: string, parent: 'and' | 'or' | null = null): ConditionToken[] {
    if (expr.t === 'board') {
      return [{t: 'board', name: expr.name, value: boardValueFor(this.model, expr.name, selfPath)}];
    }
    const parts: ConditionToken[] = [];
    expr.items.forEach((x, i) => {
      if (i > 0) {
        parts.push({t: 'op', op: expr.t as 'and' | 'or'});
      }
      parts.push(...this.conditionTokens(x, selfPath, expr.t as 'and' | 'or'));
    });
    return parent && parent !== expr.t ? [{t: 'paren', v: '('}, ...parts, {t: 'paren', v: ')'}] : parts;
  }

  /** Folds runs of uniform, unremarkable steps; search matches are never folded. */
  private foldRuns(groupId: string, rows: DependencyChainRow[]): DependencyChainRow[] {
    const plain = (r: DependencyChainRow) => r.kind === 'step' && r.indent === 0 && !r.blocked && r.waits.length <= 1 &&
      !r.waits.some(w => w.unmatched) && !r.node.failed && !this.isSearchMatch(r.node);
    const out: DependencyChainRow[] = [];
    let i = 0;
    while (i < rows.length) {
      const r = rows[i];
      if (!plain(r)) {
        out.push(r);
        i++;
        continue;
      }
      const state = (r as DependencyStep).node.state;
      let j = i;
      while (j < rows.length && plain(rows[j]) && (rows[j] as DependencyStep).node.state === state) {
        j++;
      }
      const run = rows.slice(i, j) as DependencyStep[];
      const key = run[0].node.path;
      if (run.length >= FOLD_MIN_LENGTH && !this.openedFolds.has(groupId + '|' + key)) {
        const hidden = run.slice(FOLD_KEEP, run.length - FOLD_KEEP);
        out.push(...run.slice(0, FOLD_KEEP));
        out.push({
          kind: 'fold', key, count: hidden.length,
          from: hidden[0].stage, to: hidden[hidden.length - 1].stage,
          first: hidden[0].node.path, last: hidden[hidden.length - 1].node.path, state
        });
        out.push(...run.slice(run.length - FOLD_KEEP));
      } else {
        out.push(...run);
      }
      i = j;
    }
    return out;
  }

  private readViewMode(): 'table' | 'graph' {
    try {
      return sessionStorage.getItem(VIEW_MODE_KEY) === 'table' ? 'table' : 'graph';
    } catch (e) {
      return 'graph';
    }
  }

  viewModeOf(g: DepGroup): 'table' | 'graph' {
    return this.pathViewModes.get(g.id) || this.viewMode;
  }

  setPathViewMode(g: DepGroup, mode: 'table' | 'graph'): void {
    if (this.viewModeOf(g) === mode) {
      return;
    }
    this.expandedGroups.forEach(id => {
      if (!this.pathViewModes.has(id)) {
        this.pathViewModes.set(id, this.viewMode);
      }
    });
    this.pathViewModes.set(g.id, mode);
    this.viewMode = mode;
    try {
      sessionStorage.setItem(VIEW_MODE_KEY, mode);
    } catch (e) {
    }
    this.cd.markForCheck();
  }

  graphData(g: DepGroup): CriticalPathGraphData {
    const v = this.getGroupView(g);
    if (v.graph) {
      return v.graph;
    }
    const inGroup = new Set(g.nodes);
    const workflows: CriticalPathGraphWorkflow[] = v.order.map(n => ({
      path: n.path,
      label: this.getFormattedPath(n.path),
      stage: (v.levels.get(n.path) ?? 0) + 1,
      stateClass: this.stateClass(n),
      stateKey: this.stateLabelKey(n),
      orders: n.orderIds.length,
      blocked: v.blockedNames.has(n.path),
      missing: v.neededMissing.has(n.path),
      match: this.isSearchMatch(n)
    }));
    const optionalOf = new Map<string, (b: string) => boolean>();
    v.order.forEach(n => {
      const check = checkConditions(this.model, n);
      const needed = new Set(check ? check.boards : []);
      const hasOr = n.conditions.some(c => c.expr && exprHasOr(c.expr));
      optionalOf.set(n.path, (b: string) => !!check && !needed.has(b) && hasOr);
    });
    const boards = new Map<string, CriticalPathGraphBoard>();
    const addBoard = (name: string, noPoster: boolean) => {
      if (!boards.has(name)) {
        const state = dayBoardState(this.model, name);
        boards.set(name, {
          name,
          label: this.getFormattedPath(name),
          state,
          value: boardValue(this.model, name),
          noPoster,
          canPost: state !== 'posted'
        });
      }
    };
    const links: CriticalPathGraphLink[] = [];
    const seen = new Set<string>();
    const addLink = (l: CriticalPathGraphLink) => {
      const key = l.kind + '\u0000' + l.workflow + '\u0000' + l.board;
      if (!seen.has(key)) {
        seen.add(key);
        links.push(l);
      }
    };
    g.edges.forEach(e => {
      if (!inGroup.has(e.from) || !inGroup.has(e.to)) {
        return;
      }
      addBoard(e.board, false);
      addLink({kind: 'post', workflow: e.from, board: e.board, optional: false});
      addLink({kind: e.kind, workflow: e.to, board: e.board, optional: optionalOf.get(e.to)?.(e.board) || false});
    });
    v.order.forEach(n => n.unmatchedNotices.forEach(b => {
      addBoard(b, true);
      const kind = n.consumeNotices.includes(b) && !n.expectNotices.includes(b) ? 'consume' : 'expect';
      addLink({kind, workflow: n.path, board: b, optional: optionalOf.get(n.path)?.(b) || false});
    }));
    const messages: RichPart[][] = [];
    if (g.cycle) {
      messages.push(this.cycleParts(g));
    }
    this.groupRows(g).forEach(r => {
      if (r.kind === 'note') {
        const parts: RichPart[] = [...this.noteParts(r)];
        this.shownCritical(r).forEach(c => parts.push({t: 'text', v: ' '}, ...this.criticalParts(c)));
        messages.push(parts);
      }
    });
    v.graph = {workflows, boards: Array.from(boards.values()), links, messages};
    return v.graph;
  }

  onGraphBoardSelect(e: { board: string; checked: boolean }): void {
    this.toggleBoardSelection(e.board, e.checked);
  }

  showOrdersOf(path: string): void {
    const node = this.model?.nodes.get(path);
    if (node) {
      this.showOrders(node);
    }
  }

  // ===================================================================== orders side panel

  private orderIndex: Map<string, any> | null = null;
  /** the Controller's orders of the Plan by order ID, for orders that are not part of the snapshot */
  private controllerOrderIndex = new Map<string, any>();

  buildOrdersHtml(orders: any[]): void {
    this.sideBar.orders = [];
    (orders || []).forEach(orderId => {
      const orderDetails = this.getOrderDetails(orderId);
      if (orderDetails) {
        this.sideBar.orders.push(orderDetails);
      }
    });
    this.sideBar.isVisible = this.sideBar.orders.length > 0;
    if (!this.sideBar.isVisible) {
      this.sideBarPath = null;
    }
  }

  private getOrderDetails(orderId: string): any {
    if (!this.workflowData || !this.workflowData.orders) {
      return this.controllerOrderIndex.get(orderId) || null;
    }
    if (!this.orderIndex) {
      const orders = Array.isArray(this.workflowData.orders)
        ? this.workflowData.orders
        : Object.values(this.workflowData.orders);
      this.orderIndex = new Map(orders.map((o: any) => [o.orderId, o]));
    }
    return this.orderIndex.get(orderId) || this.controllerOrderIndex.get(orderId) || null;
  }

  // ===================================================================== plans and events

  closePlan(): void {
    this.coreService.post('plans/close', {
      controllerId: this.schedulerId,
      planIds: [
        {planSchemaId: this.planSchemaId, noticeSpaceKey: this.coreService.getStringDate(this.selectedDate)}
      ]
    }).subscribe((res) => {
      this.initConf();
      this.loadSelectedDay();
      this.cd.markForCheck();
    });
  }

  openPlan(): void {
    this.coreService.post('plans/open', {
      controllerId: this.schedulerId,
      planIds: [
        {planSchemaId: this.planSchemaId, noticeSpaceKey: this.coreService.getStringDate(this.selectedDate)}
      ]
    }).subscribe((res) => {
      this.initConf();
      this.loadSelectedDay();
      this.cd.markForCheck();
    });
  }

  getFormattedPath(path: any): any {
    return this.isPathDisplay ? path?.split('/').pop() : path;
  }

  /**
   * An order of a workflow in this view changed its state (added, started, finished, suspended, resumed,
   * failed, cancelled). The Controller reports this as WorkflowStateChanged with the workflow, the same
   * event the Workflows view uses. Before, the view only reloaded on plan and notice board events, so a
   * running order stayed "Running" after it had completed until another day was selected.
   */
  private isOrderEventOfView(event: any): boolean {
    if (event?.eventType !== 'WorkflowStateChanged') {
      return false;
    }
    const path = event.workflow?.path || event.path;
    return !!path && !!this.model?.nodes.has(path);
  }

  /**
   * Reload after events. A reload that is already waiting is not restarted (with events every 2-3 s it
   * would never run); it runs EVENT_SETTLE_MS after the first event, but not earlier than EVENT_RELOAD_MS
   * after the end of the last reload. During a reload, one more reload is queued.
   */
  private scheduleEventReload(): void {
    if (this.snapshotLoading) {
      this.reloadQueued = true;
      return;
    }
    if (this.refreshTimer) {
      return;
    }
    const minGap = EVENT_RELOAD_MS[this.mode === 'timeline' ? 'timeline' : 'dependencies'];
    const wait = Math.max(EVENT_SETTLE_MS, this.lastLoadEnd + minGap - Date.now());
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null;
      if (this.snapshotLoading) {
        this.reloadQueued = true;
      } else {
        this.loadSelectedDay(true);
      }
    }, wait);
  }

  refresh(args: { eventSnapshots: any[] }): void {
    let shouldLoadPlans = false;
    let shouldLoadSnapshot = false;

    if (args.eventSnapshots && args.eventSnapshots.length > 0) {
      for (let j = 0; j < args.eventSnapshots.length; j++) {
        const event = args.eventSnapshots[j];
        if (event.eventType.match(/PlanUpdated/) && event.objectType === 'PLAN') {
          shouldLoadPlans = true;
        } else if (
          (event.eventType.match(/WorkflowPlanChanged/) && event.objectType === 'PLAN') ||
          (event.eventType.match(/NoticeBoardStateChanged/) && event.objectType === 'NOTICEBOARD') ||
          this.isOrderEventOfView(event)
        ) {
          shouldLoadSnapshot = true;
        }
      }

      if (shouldLoadPlans) {
        this.loadPlans();
      }

      if (shouldLoadSnapshot) {
        this.scheduleEventReload();
      }
    }
  }
}
