import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, inject, Input, NgZone, OnChanges, OnDestroy, OnInit, SimpleChanges, ViewChild} from '@angular/core';
import {DomSanitizer, SafeHtml} from '@angular/platform-browser';
import {CoreService} from '../../services/core.service';
import {LogSearchService} from '../../services/log-search.service';
import {NZ_MODAL_DATA, NzModalRef} from 'ng-zorro-antd/modal';
import {Subject, Subscription, debounceTime} from 'rxjs';
import * as moment from 'moment-timezone';
import {TranslateService} from '@ngx-translate/core';

interface ParsedLine {
  key?: string;
  timestamp: string;
  level: 'INFO' | 'WARN' | 'ERROR' | 'DEBUG' | 'TRACE' | 'OTHER';
  displayLevel?: string;
  isStartupBoundary?: 'START' | 'STOP';
  text: string;
  raw: string;
  rawLower: string;            // pre-lowercased for fast search comparisons
  timestampNormalized: string; // pre-normalized timestamp for fast date comparisons
  globalIdx: number; // index in allLines, set by processLogEntries
  /** Display caches, filled lazily by lineTimestamp()/highlightLine() and freed with the line on trim. */
  tsDisplay?: string;
  tsVersion?: number;
  html?: SafeHtml;
  htmlKey?: string;
}

/** Contextual block shown in filter mode: match line + N surrounding lines. */
interface ContextBlock {
  /** Global index of the first line in this block inside filteredLines. */
  startIdx: number;
  lines: { line: ParsedLine; globalIdx: number }[];
  collapsed: boolean;
}

const TIMESTAMP_RE = /^(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[,.]?\d{1,3})?(?:Z|[+-]\d{2}(?::?\d{2})?)?)\s+(BEGIN|INFO|WARN|ERROR|DEBUG|TRACE|FATAL|END)\s+/i;

// ── Order ID parsing ────────────────────────────────────────────────────────
// Matches JS7 Order IDs: #YYYY-MM-DD#<word chars, colon, hyphen>
// e.g. #2026-05-22#P0, #2026-05-22#P0:1, #2026-05-22#F1:2-suffix
const ORDER_ID_RE = /#\d{4}-\d{2}-\d{2}#[\w:-]+/g;

const STARTUP_START_RE = /\b[Ii][Nn][Ff][Oo]\b.*\bStartUp\b.*\bSTART\b/;
const STARTUP_STOP_RE  = /\b[Ii][Nn][Ff][Oo]\b.*\bStartUp\b.*\bSTOP\b/;

/**
 * Finds the JS7 Order ID token that contains `cursorIndex` in `text`.
 * Returns the token and its [start, end) offsets, or null.
 */
export function extractOrderId(
  text: string,
  cursorIndex: number
): { id: string; start: number; end: number } | null {
  ORDER_ID_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ORDER_ID_RE.exec(text)) !== null) {
    const start = m.index;
    const end   = start + m[0].length;
    if (cursorIndex >= start && cursorIndex <= end) {
      return { id: m[0], start, end };
    }
  }
  return null;
}

/** Returns the character offset of (targetNode, targetOffset) within rootEl's full text. */
function getCharOffsetInElement(rootEl: Element, targetNode: Node, targetOffset: number): number {
  const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
  let total = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node === targetNode) return total + targetOffset;
    total += (node.textContent || '').length;
  }
  return total + targetOffset;
}

/** Creates a DOM Range spanning [startOffset, endOffset) inside rootEl's text nodes. */
function buildRangeInElement(rootEl: Element, startOffset: number, endOffset: number): Range | null {
  const range = document.createRange();
  const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
  let pos = 0;
  let startDone = false;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const len = (node.textContent || '').length;
    if (!startDone && startOffset <= pos + len) {
      range.setStart(node, startOffset - pos);
      startDone = true;
    }
    if (startDone && endOffset <= pos + len) {
      range.setEnd(node, endOffset - pos);
      return range;
    }
    pos += len;
  }
  return null;
}

function parseLine(raw: string): ParsedLine {
  const rawLower = raw.toLowerCase();
  const m = raw.match(TIMESTAMP_RE);
  if (m) {
    const lvlStr = m[2].toUpperCase();
    let level: ParsedLine['level'] = 'OTHER';
    let displayLevel: string | undefined;
    if (lvlStr === 'INFO')                              level = 'INFO';
    else if (lvlStr === 'WARN')                         level = 'WARN';
    else if (lvlStr === 'ERROR' || lvlStr === 'FATAL')  level = 'ERROR';
    else if (lvlStr === 'DEBUG')                        level = 'DEBUG';
    else if (lvlStr === 'TRACE')                        level = 'TRACE';
    else if (lvlStr === 'BEGIN') { level = 'INFO'; displayLevel = 'BEGIN'; }
    else if (lvlStr === 'END') { level = 'INFO'; displayLevel = 'END'; }
    const timestampNormalized = m[1].replace(',', '.').replace(/^(\d{4}-\d{2}-\d{2}) /, '$1T').replace(/(Z|[+-]\d{2}(?::?\d{2})?)$/, '');
    return { timestamp: m[1], timestampNormalized, level, displayLevel, text: raw.slice(m[0].length).replace(/\r?\n$/, ''), raw, rawLower, globalIdx: 0 };
  }
  return { timestamp: '', timestampNormalized: '', level: 'OTHER', text: raw.replace(/\r?\n$/, ''), raw, rawLower, globalIdx: 0 };
}

/** Predefined quick-search presets. kind='boundary' items navigate startup boundaries directly. */
const PREDEFINED_SEARCHES: { label: string; value: string; kind?: 'boundary'; boundary?: 'START' | 'STOP' }[] = [
  { label: 'logConsole.label.predefined.error',    value: 'ERROR'    },
  { label: 'logConsole.label.predefined.warn',     value: 'WARN'     },
  { label: 'logConsole.label.predefined.started',  value: 'Started',  kind: 'boundary', boundary: 'START' },
  { label: 'logConsole.label.predefined.shutdown', value: 'Shutdown', kind: 'boundary', boundary: 'STOP'  },
];

/** Context line count options for filter mode. */
const CONTEXT_OPTIONS = [
  { label: '2 lines', value: 2 },
  { label: '5 lines', value: 5 },
  { label: '10 lines', value: 10 },
  { label: '20 lines', value: 20 },
];

export interface LogConsoleRequest {
  type: 'controller' | 'agent' | 'joc';
  controllerId?: string;
  role?: string;
  agentId?: string;
  subagentId?: string;
  serviceId?: string;
  /** REST level: WARN | INFO | DEBUG  (no TRACE — DEBUG includes TRACE automatically). */
  level?: string;
  dateFrom?: string;
  dateTo?: string;
  timeZone?: string;
  numOfLines?: number;
  /** Max lines per running-log poll (sent as `limit` to the running API). */
  limit?: number;
}

@Component({
  standalone: false,
  selector: 'app-log-console',
  templateUrl: './log-console.component.html',
  styleUrls: ['./log-console.component.scss', './log-console.toolbar.scss'],

})
export class LogConsoleComponent implements OnInit, AfterViewInit, OnChanges, OnDestroy {
  @Input() request: LogConsoleRequest = { type: 'controller' };

  allLines: ParsedLine[] = [];
  // Cached computed arrays — updated by private methods, never re-derived as getters.
  filteredLines: ParsedLine[] = [];
  contextBlocks: ContextBlock[] = [];
  levelCounts: Record<string, number> = { error: 0, warn: 0, info: 0, debug: 0, trace: 0, other: 0 };
  hasInfo  = false;
  hasWarn  = false;
  hasError = false;
  hasDebug = false;
  hasTrace = false;
  isLoading = false;
  isLoadingNext = false;
  isLoadingPrev = false;
  isDownloading = false;
  maxLogLines = 7000;
  /** Session token returned by /log — passed as logToken in /log/next and /log/prev. */
  logToken: string | null = null;
  /** Cursor key of the first line in the buffer — sent as key in /log/prev requests. */
  firstKey: string | null = null;
  /** Cursor key of the last line in the buffer — sent as key in /log/next requests. */
  lastKey: string | null = null;
  /** True when the API signals no newer log lines exist — switches polling to /log/running. */
  lastLogLineReached = false;
  /** True when the API signals no older log lines exist. */
  firstLogLineReached = false;
  /** True when /log/running signals the log session is completely over — stops all polling. */
  isLogComplete = false;
  /** True when the API signals the dateTo filter boundary was hit — /log/next returns empty without force=true. */
  dateToReached = false;
  /** True when the API signals the numOfLines limit was hit — /log/next returns empty without force=true. */
  numOfLinesReached = false;
  /** When true, /log/next and /log/running send force=true to load lines past the dateTo/numOfLines boundary. */
  forceEnabled = false;
  /** Timezone returned by the API in each response — the Controller/Agent's own timezone. */
  timeZone = '';
  /** preferences.logTimezone: true = convert to user profile tz; false = display in controller tz */
  logTimezone = false;
  /** User's profile timezone (preferences.zone), populated from sessionStorage in ngOnInit. */
  profileTz = '';
  /**
   * Per-window display mode override (Option A toggle).
   * null   = follow global `logTimezone` preference
   * 'profile'  = always convert to user profile tz (regardless of preference)
   * 'original' = show timestamps exactly in the Controller/Agent tz (no conversion)
   */
  _tzOverride: 'profile' | 'original' | null = null;

  // ── Level visibility checkboxes (display filter, not REST level) ──────────
  filters = { info: true, warn: true, error: true, debug: true, trace: true };

  // ── Global search (shared via LogSearchService) ────────────────────────────
  searchTerm = '';
  /** Debounced, trimmed, lowercased search term used for all computations. */
  private _committedSearchTerm = '';
  /** Subject that feeds the 300 ms debounce before committing a search. */
  private readonly _searchDebounce = new Subject<string>();
  readonly predefined = PREDEFINED_SEARCHES;
  predefinedOpen = false;
  activePredefined: string | null = null;

  // ── Filter term (controls which lines are visible) ─────────────────────────
  filterTerm = '';
  private _committedFilterTerm = '';
  private readonly _filterDebounce = new Subject<string>();
  filterRegexMode = false;
  filterRegexError = '';
  private _committedFilterRegexMode = false;
  private _compiledFilterRegExp: RegExp | null = null;
  /** When true, lines that MATCH the filter term are hidden; non-matching lines are shown. */
  reverseFilter = false;

  // ── Search term (highlights / navigates within visible lines) ─────────────────
  /** When true, lines that do NOT match the search term are highlighted and navigated. */
  reverseSearch = false;

  // ── Unified single input (routes to search or filter pipeline based on mode) ──────────
  /** 'search' = highlight/navigate visible lines; 'filter' = hide non-matching lines. */
  inputMode: 'search' | 'filter' = 'search';
  /** Bound to the single visible input element. Routed to the active pipeline. */
  unifiedTerm = '';
  /** Controls the mode-selector dropdown open state. */
  inputModeOpen = false;

  /** Active regex mode for the current input pipeline. */
  get unifiedRegexMode(): boolean {
    return this.inputMode === 'search' ? this.regexMode : this.filterRegexMode;
  }

  /** Active reverse flag for the current input pipeline. */
  get unifiedReverse(): boolean {
    return this.inputMode === 'search' ? this.reverseSearch : this.reverseFilter;
  }

  /** Active regex error for the current input pipeline. */
  get unifiedRegexError(): string {
    return this.inputMode === 'search' ? this.regexError : this.filterRegexError;
  }

  // ── Search mode ────────────────────────────────────────────────────────────
  /** true = filtered mode (only matching lines + context), false = full log with highlights */
  filterMode = false;
  /** Number of context lines shown above/below each match in filter mode. */
  contextLines = 5;
  /** true = show contextLines lines around each match; false = show only exact match lines */
  contextMode = false;
  readonly contextOptions = CONTEXT_OPTIONS;

  followTail = false;
  private _atBottom = false;

  @ViewChild('logBody') logBodyRef?: ElementRef<HTMLElement>;
  @ViewChild('searchInput') searchInputRef?: ElementRef<HTMLInputElement>;

  private destroyed = false;
  private searchSub?: Subscription;
  private debounceSub?: Subscription;
  private pollTimer?: ReturnType<typeof setTimeout>;
  private _activePollSub?: Subscription;
  private readonly POLL_INTERVAL_MS = 3000;
  /** Delay for the next scheduled poll: 0 while catching up or after a long poll, POLL_INTERVAL_MS when idle. */
  private _nextPollDelay = 3000;
  /** A /log/running response faster than this is not treated as a completed long poll (avoids a tight loop). */
  private readonly LONG_POLL_MIN_MS = 1000;
  /** Consecutive failed polls; drives the retry backoff while follow-tail is on. */
  private _pollErrorCount = 0;
  private readonly MAX_POLL_BACKOFF_MS = 30000;
  private _visibilityHandler?: () => void;
  private _isProcessingTrim = false;
  private _userLeftBottom = false;
  /** Time until which scroll events count as caused by the user (wheel, touch, keys, scrollbar, jump/top buttons). */
  private _userScrollIntentUntil = 0;
  /** Time until which the user is scrolling UP (wheel up, ArrowUp/PageUp/Home, touch): no scroll-to-bottom, no resume. */
  private _scrollUpIntentUntil = 0;
  private readonly USER_SCROLL_INTENT_MS = 600;
  /** Distance from the end that counts as "really at the bottom" for pausing/resuming follow-tail. */
  private readonly FOLLOW_BOTTOM_PX = 20;
  /** True while a pointer (mouse/touch) is pressed in the log body, e.g. while dragging the scrollbar or selecting. */
  private _pointerDownInBody = false;
  /** scrollTop seen by the previous scroll event; follow-tail pauses only when it decreases. */
  private _lastScrollTop = 0;
  private _userInputHandlers: Array<{target: EventTarget; type: string; fn: (e: Event) => void}> = [];
  private readonly _ngZone = inject(NgZone);
  private _scrollToBottomTimer: ReturnType<typeof setTimeout> | undefined;
  /** Incremented when the displayed timezone changes; lines re-format their cached timestamp lazily. */
  private _tsVersion = 0;
  /** Compiled search RegExp; reused across cache-miss calls while the search term is unchanged. */
  private _cachedHighlightRegExp: RegExp | null = null;
  private _cachedHighlightTerm = '';
  /** true = treat search term as a JavaScript regular expression. */
  regexMode = false;
  /** Validation error message when regexMode is on and the pattern is invalid; '' when valid. */
  regexError = '';
  private _committedRegexMode = false;
  /** Non-global RegExp for .test() checks in line filtering (regex mode only). */
  private _compiledSearchRegExp: RegExp | null = null;
  /** Global RegExp reused by _countOccurrences — avoids constructing a new RegExp per matched line. */
  private _compiledSearchRegExpGI: RegExp | null = null;
  /** Cached level+date-only pool built by computeFilteredLines; reused by computeContextBlocks. */
  private _levelDatePool: ParsedLine[] | null = null;
  /** Incremented by every computeFilteredLines call and _computeFilteredLinesChunked start;
   *  in-flight async chunks self-abort when they see a mismatch. */
  private _filterVersion = 0;
  /** Incremented by every computeSearchMatches call and _computeSearchMatchesChunked start;
   *  in-flight async chunks self-abort when they see a mismatch. */
  private _searchVersion = 0;
  private readonly FILTER_CHUNK_SIZE = 500;
  /** Sorted globalIdx array of lines matching the current search term — for prev/next navigation. */
  _searchMatchIdxs: number[] = [];
  /** 0-based index into _searchMatchIdxs for the currently active navigation position. */
  _searchJumpIdx: number | null = null;
  /** Per-occurrence navigation list — one entry per match token across all matching lines.
   *  Multiple entries share the same globalIdx when a term appears more than once in a line. */
  _searchMatchPositions: Array<{globalIdx: number; occurrenceInLine: number}> = [];
  private syslogResizeHandler?: () => void;
  /** Per-level: 0-based index of the last jumped-to occurrence in the DOM list. */
  private readonly levelJumpIndices = new Map<string, number>();
  /** Per-level: last navigation direction. Clicking the badge reuses this (default 'next'). */
  readonly levelLastDir = new Map<string, 'next' | 'prev'>();
  /** Last direction used for search navigation — Enter key repeats it. */
  _lastSearchDir: 'next' | 'prev' = 'next';
  /** True when there is criteria in localStorage available to paste. */
  hasCopiedCriteria = false;
  private _storageHandler?: (e: StorageEvent) => void;
  /** Tracks how many LogConsoleComponent instances are alive in this window. */
  private static _openWindowCount = 0;
  /** True once the single beforeunload handler has been registered for this window. */
  private static _beforeUnloadRegistered = false;
  /** Per-level counts within the currently visible (filtered) lines — denominator for occurrence labels. */
  filteredLevelCounts: Record<string, number> = { error: 0, warn: 0, info: 0, debug: 0, trace: 0 };
  /** globalIdx set of lines matching the search term — eliminates per-line re-evaluation in template. */
  private _matchLineSet = new Set<number>();
  /** When set, search-match navigation targets startup boundary lines of this type instead of a text term. */
  private _boundaryKind: 'START' | 'STOP' | null = null;
  /** Per-level sorted globalIdx arrays from filteredLines — eliminates querySelectorAll during navigation. */
  private levelLineMap = new Map<string, number[]>();
  /** True while the user has a live text selection inside the log body — used to suppress
   *  DOM-destructive operations (markForCheck, followTail polls) that would clear the selection. */
  private _userSelecting = false;
  private _selectionChangeHandler?: () => void;

  // ── Client-side date range filter ─────────────────────────────────────────
  /** Bound to the date-picker inputs as ISO strings (YYYY-MM-DDTHH:mm). */
  dateFilterFromStr = '';
  dateFilterToStr   = '';
  /** Controls visibility of the date filter inline section. */
  showDateFilter = false;
  /** Debounce subject for date filter input changes (150ms). */
  private readonly _dateFilterDebounce = new Subject<void>();
  /** preferences.numOfNextLogLines: max lines returned per running-log poll request. */
  private numOfNextLogLines: number | undefined = 1000;

  constructor(
    private coreService: CoreService,
    private sanitizer: DomSanitizer,
    private logSearch: LogSearchService,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    LogConsoleComponent._openWindowCount++;
    // Popup windows closed via the browser ✕ button bypass Angular's ngOnDestroy.
    // Register a single beforeunload handler per window so criteria is always cleared
    // when the browser window itself is closed.
    if (!LogConsoleComponent._beforeUnloadRegistered) {
      LogConsoleComponent._beforeUnloadRegistered = true;
      window.addEventListener('beforeunload', () => {
        localStorage.removeItem('log-console-criteria');
      });
    }
    // Persist window size so the next system-log popup opens at the same size.
    this.syslogResizeHandler = () => {
      window.localStorage['syslog_window_wt'] = String(window.innerWidth);
      window.localStorage['syslog_window_ht'] = String(window.innerHeight);
    };
    window.addEventListener('resize', this.syslogResizeHandler);
    this.syslogResizeHandler(); // save initial size immediately

    // Enable paste button if criteria were copied in a previous session or another window.
    this.hasCopiedCriteria = !!localStorage.getItem('log-console-criteria');
    // Cross-window sync: storage event fires in every window EXCEPT the one that wrote.
    this._storageHandler = (e: StorageEvent) => {
      if (e.key === 'log-console-criteria' && e.newValue) {
        this.hasCopiedCriteria = true;
        this.cdr.markForCheck();
      }
    };
    window.addEventListener('storage', this._storageHandler);

    // Track whether the user has an active text selection inside this log window.
    // Used to suppress DOM-destructive operations that would clear the selection.
    this._selectionChangeHandler = () => {
      const sel = window.getSelection();
      const body = this.logBodyRef?.nativeElement;
      if (!sel || sel.isCollapsed || !body) {
        this._userSelecting = false;
        return;
      }
      // Check if the selection anchor is inside our log body.
      const anchor = sel.anchorNode;
      this._userSelecting = anchor ? body.contains(anchor) : false;
    };
    document.addEventListener('selectionchange', this._selectionChangeHandler);

    // Browsers throttle timers in hidden tabs (down to about once per minute), so follow-tail
    // falls behind there; poll at once when the tab becomes visible again.
    this._visibilityHandler = () => {
      if (!document.hidden && this.followTail && !this._userLeftBottom && !this.isLoadingNext && !this.isLoadingPrev) {
        this.scheduleNextPoll(0);
      }
    };
    document.addEventListener('visibilitychange', this._visibilityHandler);

    // Debounced search commitment — only recomputes search highlights/navigation 300ms after typing stops.
    this.debounceSub = this._searchDebounce.pipe(debounceTime(300)).subscribe(term => {
      this.commitSearch(term);
    });
    // Debounced filter commitment — recomputes visible lines 300ms after typing stops.
    this.debounceSub.add(
      this._filterDebounce.pipe(debounceTime(300)).subscribe(term => {
        this.commitFilter(term);
      })
    );
    // Debounced date filter — recomputes filtered lines 150ms after last input change.
    this.debounceSub.add(
      this._dateFilterDebounce.pipe(debounceTime(150)).subscribe(() => {
        this._computeFilteredLinesChunked(() => {
          this._safeMarkForCheck();
          setTimeout(() => { if (!this.destroyed) { this.computeContextBlocks(); this.cdr.markForCheck(); } }, 0);
        });
      })
    );
    // Sync with global search state (apply immediately — another window already debounced).
    const current = this.logSearch.currentTerm;
    if (current) {
      this.searchTerm = current;
      this.unifiedTerm = current;
      this.commitSearch(current);
    }
    this.searchSub = this.logSearch.searchTerm$.subscribe(term => {
      if (this.searchTerm !== term) {
        this.searchTerm = term;
        this.unifiedTerm = term;
        this.commitSearch(term);
      }
    });

    // Read logTimezone preference and user profile timezone from session storage.
    if (sessionStorage['preferences']) {
      try {
        const prefs = JSON.parse(sessionStorage['preferences']);
        this.logTimezone = prefs.logTimezone === true;
        this.profileTz   = prefs.zone || '';
        if (prefs.numOfLogLines)     this.maxLogLines     = Number(prefs.numOfLogLines)     || 7000;
        if (prefs.numOfNextLogLines) this.numOfNextLogLines = Number(prefs.numOfNextLogLines) || 1000;
      } catch { /**/ }
    }
    if (!this.profileTz) {
      this.profileTz = this.coreService.getTimeZone();
    }

    if (this.request?.dateFrom) {
      this.fetchLog();
    }
  }

  ngAfterViewInit(): void {
    // Follow-tail pauses only on scrolling the user caused. Scroll events from programmatic
    // scrolling, scroll anchoring or layout changes are not preceded by any of these inputs.
    const body = this.logBodyRef?.nativeElement;
    if (!body) return;
    const SCROLL_KEYS = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '];
    // Registered outside Angular: these fire constantly while scrolling and only set fields,
    // so they must not trigger change detection over all log rows.
    const add = (target: EventTarget, type: string, fn: (e: Event) => void) => {
      this._ngZone.runOutsideAngular(() => target.addEventListener(type, fn, {passive: true}));
      this._userInputHandlers.push({target, type, fn});
    };
    // Upward input pauses follow-tail at once, before any scroll event: waiting for the view to
    // be 150 px away from the bottom let new lines (scroll-to-bottom) or a running trim pull the
    // user straight back to the end.
    add(body, 'wheel', (e: Event) => {
      this._noteUserScrollIntent();
      const deltaY = (e as WheelEvent).deltaY;
      if (deltaY < 0) this._pauseOnScrollUp();
      else if (deltaY > 0) this._resumeIfAtEnd(); // already at the end: no scroll event would resume
    });
    let touchY: number | null = null;
    add(body, 'touchstart', (e: Event) => { touchY = (e as TouchEvent).touches[0]?.clientY ?? null; });
    add(body, 'touchmove', (e: Event) => {
      this._noteUserScrollIntent();
      const y = (e as TouchEvent).touches[0]?.clientY;
      if (touchY !== null && y !== undefined && y > touchY + 5) this._pauseOnScrollUp(); // finger down = content up
      if (y !== undefined) touchY = y;
    });
    add(body, 'pointerdown', () => { this._pointerDownInBody = true; this._noteUserScrollIntent(); });
    const onPointerUp = () => {
      if (this._pointerDownInBody) {
        this._pointerDownInBody = false;
        this._noteUserScrollIntent();
        if (this.followTail && !this._userLeftBottom && !this.isLoadingNext && !this.isLoadingPrev) {
          // back inside Angular so the poll's response updates the view
          this._ngZone.run(() => this.scheduleNextPoll(0)); // a poll deferred while the pointer was down runs now
        }
      }
    };
    add(window, 'pointerup', onPointerUp);
    add(window, 'pointercancel', onPointerUp);
    add(window, 'keydown', (e: Event) => {
      const key = (e as KeyboardEvent).key;
      if (!SCROLL_KEYS.includes(key)) return;
      // Keys typed into the toolbar inputs do not scroll the log.
      const target = e.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      this._noteUserScrollIntent();
      if (key === 'ArrowUp' || key === 'PageUp' || key === 'Home') this._pauseOnScrollUp();
      else if (key === 'ArrowDown' || key === 'PageDown' || key === 'End') this._resumeIfAtEnd();
    });
  }

  /** Resumes a paused follow-tail when the user scrolls down while the view is already at the end. */
  private _resumeIfAtEnd(): void {
    const el = this.logBodyRef?.nativeElement;
    if (!el || !this.followTail || !this._userLeftBottom || this._isScrollingUp) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - this.FOLLOW_BOTTOM_PX) {
      this._ngZone.run(() => {
        this._userLeftBottom = false;
        this.activeLineIdx = null;
        this.scheduleNextPoll(0);
        this.cdr.markForCheck();
      });
    }
  }

  /** Pauses follow-tail because the user scrolls up; called from input handlers (outside Angular). */
  private _pauseOnScrollUp(): void {
    this._scrollUpIntentUntil = Date.now() + this.USER_SCROLL_INTENT_MS;
    if (!this.followTail || this._userLeftBottom) return;
    this._ngZone.run(() => {
      this._userLeftBottom = true;
      this.clearPollTimer();
      this.activeLineIdx = null;
      clearTimeout(this._scrollToBottomTimer);
      this._scrollToBottomTimer = undefined;
      this.cdr.markForCheck();
    });
  }

  private get _isScrollingUp(): boolean {
    return Date.now() <= this._scrollUpIntentUntil;
  }

  /** Marks the next scroll events as caused by the user; `extraMs` covers smooth scrolling. */
  private _noteUserScrollIntent(extraMs = 0): void {
    this._userScrollIntentUntil = Date.now() + this.USER_SCROLL_INTENT_MS + extraMs;
  }

  private get _isUserScroll(): boolean {
    return this._pointerDownInBody || Date.now() <= this._userScrollIntentUntil;
  }

  /** True while follow-tail is on but not following: the user scrolled up, is selecting text, or the
   *  "number of lines" / "date to" limit was reached without "force" (polling stops then). */
  get followTailPaused(): boolean {
    return this.followTail && (this._userLeftBottom || (this._userSelecting && this._pointerDownInBody)
      || ((this.dateToReached || this.numOfLinesReached) && !this.forceEnabled));
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['request'] && !changes['request'].firstChange && this.request?.dateFrom) {
      this.reload();
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.clearPollTimer();
    this._activePollSub?.unsubscribe();
    this._activePollSub = undefined;
    if (this.copyFeedbackTimer !== undefined) {
      clearTimeout(this.copyFeedbackTimer);
      this.copyFeedbackTimer = undefined;
    }
    if (this._lineClickTimer !== undefined) {
      clearTimeout(this._lineClickTimer);
      this._lineClickTimer = undefined;
    }
    this.searchSub?.unsubscribe();
    this.debounceSub?.unsubscribe();
    this._searchDebounce.complete();
    this._filterDebounce.complete();
    this._dateFilterDebounce.complete();
    if (this.syslogResizeHandler) {
      window.removeEventListener('resize', this.syslogResizeHandler);
    }
    if (this._selectionChangeHandler) {
      document.removeEventListener('selectionchange', this._selectionChangeHandler);
    }
    if (this._visibilityHandler) {
      document.removeEventListener('visibilitychange', this._visibilityHandler);
    }
    this._userInputHandlers.forEach(h => h.target.removeEventListener(h.type, h.fn));
    this._userInputHandlers = [];
    if (this._storageHandler) {
      window.removeEventListener('storage', this._storageHandler);
    }
    if (--LogConsoleComponent._openWindowCount === 0) {
      localStorage.removeItem('log-console-criteria');
    }
  }

  // ── Search ─────────────────────────────────────────────────────────────────

  onSearchChange(): void {
    // Push to debounce subject — actual computation happens after 300ms idle.
    this._searchDebounce.next(this.searchTerm);
  }

  clearSearch(): void {
    this.searchTerm = '';
    this.commitSearch('');
    this.logSearch.clearTerm();
  }

  applyPredefined(item: { label: string; value: string; kind?: 'boundary'; boundary?: 'START' | 'STOP' }): void {
    this.activePredefined = item.value;
    if (item.kind === 'boundary' && item.boundary) {
      this._boundaryKind        = item.boundary;
      this._committedSearchTerm = '';
      this._cachedHighlightTerm = '';
      this._searchJumpIdx       = null;
      this.computeSearchMatches();
      this.jumpToSearchMatch('next');
      return;
    }
    if (this.inputMode === 'filter') {
      this.filterTerm = item.value;
      this.commitFilter(item.value);
    } else {
      this.searchTerm = item.value;
      this.commitSearch(item.value);
      this.logSearch.setTerm(item.value);
    }
    this.jumpToSearchMatch('next');
  }

  // ── Copy / paste criteria across windows ──────────────────────────────────

  copyCriteria(): void {
    const criteria = {
      inputMode: this.inputMode,
      term: this.unifiedTerm,
      predefined: this.activePredefined,
      searchRegexMode: this.regexMode,
      searchReverse: this.reverseSearch,
      filterRegexMode: this.filterRegexMode,
      filterReverse: this.reverseFilter,
      filters: { ...this.filters },
      contextMode: this.contextMode,
      contextLines: this.contextLines,
      dateFilterFromStr: this.dateFilterFromStr,
      dateFilterToStr: this.dateFilterToStr,
    };
    localStorage.setItem('log-console-criteria', JSON.stringify(criteria));
    this.hasCopiedCriteria = true;
  }

  pasteCriteria(): void {
    const raw = localStorage.getItem('log-console-criteria');
    if (!raw) return;
    try {
      const c = JSON.parse(raw);
      const mode: 'search' | 'filter' = c.inputMode === 'filter' ? 'filter' : 'search';
      const term: string = typeof c.term === 'string' ? c.term : '';

      // Restore both pipeline settings so switching modes later works correctly.
      this.regexMode       = !!c.searchRegexMode;
      this.reverseSearch   = !!c.searchReverse;
      this.filterRegexMode = !!c.filterRegexMode;
      this.reverseFilter   = !!c.filterReverse;

      // Restore level visibility checkboxes.
      if (c.filters) {
        this.filters = {
          info:  c.filters.info  !== false,
          warn:  c.filters.warn  !== false,
          error: c.filters.error !== false,
          debug: c.filters.debug !== false,
          trace: c.filters.trace !== false,
        };
      }

      // Restore context settings.
      this.contextMode  = !!c.contextMode;
      this.contextLines = typeof c.contextLines === 'number' ? c.contextLines : 5;

      // Restore date range filter.
      this.dateFilterFromStr = typeof c.dateFilterFromStr === 'string' ? c.dateFilterFromStr : '';
      this.dateFilterToStr   = typeof c.dateFilterToStr   === 'string' ? c.dateFilterToStr   : '';
      if (this.dateFilterFromStr || this.dateFilterToStr) {
        this.showDateFilter = true;
      }

      // Switch to saved mode and apply term.
      this.inputMode   = mode;
      this.filterMode  = mode === 'filter';
      this.unifiedTerm = term;

      // Reset committed guards so the early-return checks inside commitFilter /
      // commitSearch always fail — otherwise changed date range, level filters,
      // reverse mode, or context settings would be silently ignored when the
      // term itself hasn't changed.
      this._committedFilterTerm      = '';
      this._committedFilterRegexMode = !this.filterRegexMode;
      this._committedSearchTerm      = '';
      this._committedRegexMode       = !this.regexMode;

      if (mode === 'filter') {
        this.filterTerm = term;
        this.searchTerm = '';
        // commitFilter → computeFilteredLines + computeContextBlocks + markForCheck
        this.commitFilter(term);
      } else {
        this.searchTerm = term;
        this.filterTerm = '';
        // Rebuild filteredLines with new level + date filters BEFORE searching within them.
        this.computeFilteredLines();
        this.computeContextBlocks();
        // commitSearch → computeSearchMatches on the fresh filteredLines + markForCheck
        this.commitSearch(term);
        if (term) { this.logSearch.setTerm(term); } else { this.logSearch.clearTerm(); }
      }

      // Restore predefined selection — re-apply via applyPredefined so boundary kind,
      // match data, and navigation all re-initialise correctly.
      const savedPredefined: string | null = typeof c.predefined === 'string' ? c.predefined : null;
      if (savedPredefined) {
        const predItem = this.predefined.find(p => p.value === savedPredefined);
        if (predItem) { this.applyPredefined(predItem); }
      } else {
        this.activePredefined = null;
      }

      this.cdr.markForCheck();
    } catch { /**/ }
  }

  // ── Unified input handlers ──────────────────────────────────────────────────────────

  onUnifiedTermChange(): void {
    this.activePredefined = null;
    if (this.inputMode === 'filter') {
      this.filterTerm = this.unifiedTerm;
      this._filterDebounce.next(this.unifiedTerm);
    } else {
      this.searchTerm = this.unifiedTerm;
      this._searchDebounce.next(this.unifiedTerm);
    }
  }

  clearUnifiedInput(): void {
    this._boundaryKind    = null;
    this.activePredefined = null;
    this.unifiedTerm = '';
    if (this.inputMode === 'filter') {
      this.filterTerm = '';
      this.commitFilter('');
    } else {
      this.searchTerm = '';
      this.commitSearch('');
      this.logSearch.clearTerm();
    }
  }

  onUnifiedRegexModeChange(): void {
    if (this.inputMode === 'filter') {
      this.filterRegexMode = !this.filterRegexMode;
      this.onFilterRegexModeChange();
    } else {
      this.regexMode = !this.regexMode;
      this.onRegexModeChange();
    }
  }

  toggleUnifiedReverse(): void {
    if (this.inputMode === 'filter') {
      this.toggleReverseFilter();
    } else {
      this.toggleReverseSearch();
    }
  }

  /**
   * Switches the input mode between 'search' and 'filter'.
   * Clears the previous pipeline's term and routes the current typed value
   * (unifiedTerm) to the new pipeline.
   */
  setInputMode(mode: 'search' | 'filter'): void {
    if (this.inputMode === mode) return;
    // Clear the pipeline we are leaving
    if (this.inputMode === 'filter') {
      this.filterTerm = '';
      this.commitFilter('');
    } else {
      this.searchTerm = '';
      this.commitSearch('');
      this.logSearch.clearTerm();
    }
    this.inputMode  = mode;
    // Search mode = highlight (all lines visible), Filter mode = context-block view.
    this.filterMode = (mode === 'filter');
    // Route any already-typed text to the new pipeline
    if (this.unifiedTerm) {
      if (mode === 'filter') {
        this.filterTerm = this.unifiedTerm;
        this.commitFilter(this.unifiedTerm);
      } else {
        this.searchTerm = this.unifiedTerm;
        this.commitSearch(this.unifiedTerm);
      }
    }
  }

  onFilterChange(): void {
    this._computeFilteredLinesChunked(() => {
      this._safeMarkForCheck();
      setTimeout(() => { if (!this.destroyed) { this.computeContextBlocks(); this.cdr.markForCheck(); } }, 0);
    });
  }

  onFilterTermChange(): void {
    this._filterDebounce.next(this.filterTerm);
  }

  clearFilterTerm(): void {
    this.filterTerm = '';
    this.commitFilter('');
  }

  onFilterRegexModeChange(): void {
    this._committedFilterTerm = ''; // force recommit even if term is unchanged
    this._searchJumpIdx = null;
    this.commitFilter(this.filterTerm);
  }

  toggleReverseFilter(): void {
    this.reverseFilter = !this.reverseFilter;
    this._computeFilteredLinesChunked(() => {
      this._safeMarkForCheck();
      setTimeout(() => { if (!this.destroyed) { this.computeContextBlocks(); this.cdr.markForCheck(); } }, 0);
    });
  }

  toggleReverseSearch(): void {
    this.reverseSearch = !this.reverseSearch;
    this._computeSearchMatchesChunked(() => { this._safeMarkForCheck(); });
  }

  onDateFilterChange(): void {
    // Push to debounce — actual recompute happens 150ms after typing stops.
    this._dateFilterDebounce.next();
  }

  clearDateFilter(): void {
    this.dateFilterFromStr = '';
    this.dateFilterToStr   = '';
    this._computeFilteredLinesChunked(() => {
      this._safeMarkForCheck();
      setTimeout(() => { if (!this.destroyed) { this.computeContextBlocks(); this.cdr.markForCheck(); } }, 0);
    });
  }

  clearDateFrom(): void {
    this.dateFilterFromStr = '';
    this._dateFilterDebounce.next();
  }

  clearDateTo(): void {
    this.dateFilterToStr = '';
    this._dateFilterDebounce.next();
  }

  /**
   * Toggle the date filter panel.
   * Opening: shows the date input row.
   * Closing: hides the row AND clears any active filter so lines are never
   * silently hidden after the panel is dismissed.
   */
  toggleDateFilter(): void {
    if (this.showDateFilter) {
      this.showDateFilter = false;
      if (this.dateFilterFromStr || this.dateFilterToStr) {
        this.clearDateFilter();
      }
    } else {
      this.showDateFilter = true;
    }
  }

  onContextLinesChange(): void {
    this.computeContextBlocks();
  }

  // ── Filter commitment ────────────────────────────────────────────────────

  private commitFilter(raw: string): void {
    const trimmed = raw.trim();
    const term = this.filterRegexMode ? trimmed : trimmed.toLowerCase();

    if (this.filterRegexMode && trimmed) {
      try {
        new RegExp(trimmed);
        this.filterRegexError = '';
      } catch (e) {
        this.filterRegexError = (e as Error).message;
        this.cdr.markForCheck();
        return;
      }
    } else {
      this.filterRegexError = '';
    }

    if (this._committedFilterTerm === term && this._committedFilterRegexMode === this.filterRegexMode) return;
    this._boundaryKind             = null;
    this._committedFilterTerm      = term;
    this._committedFilterRegexMode = this.filterRegexMode;
    this._compiledFilterRegExp     = (this.filterRegexMode && term) ? new RegExp(term, 'i') : null;
    this._searchJumpIdx            = null;
    this._computeFilteredLinesChunked(() => {
      this._safeMarkForCheck();
      setTimeout(() => { if (!this.destroyed) { this.computeContextBlocks(); this.cdr.markForCheck(); } }, 0);
    });
  }

  // ── Search commitment & cache management ──────────────────────────────────

  private commitSearch(raw: string): void {
    const trimmed = raw.trim();
    const term = this.regexMode ? trimmed : trimmed.toLowerCase();

    // Validate regex pattern before committing — guard against SyntaxError.
    if (this.regexMode && trimmed) {
      try {
        new RegExp(trimmed);
        this.regexError = '';
      } catch (e) {
        this.regexError = (e as Error).message;
        this.cdr.markForCheck();
        return; // Do not commit invalid pattern
      }
    } else {
      this.regexError = '';
    }

    if (this._committedSearchTerm === term && this._committedRegexMode === this.regexMode) return;
    this._boundaryKind        = null;
    this._committedSearchTerm = term;
    this._committedRegexMode  = this.regexMode;
    this._searchJumpIdx       = null;
    // Build compiled RegExp for .test() in filtering — non-global to avoid lastIndex mutation.
    this._compiledSearchRegExp   = (this.regexMode && term) ? new RegExp(term, 'i')  : null;
    // Global variant reused by _countOccurrences — avoids constructing a new RegExp per matched line.
    this._compiledSearchRegExpGI = (this.regexMode && term) ? new RegExp(term, 'gi') : null;
    // Force highlight RegExp to be rebuilt in highlightLine(); each line's cached HTML is
    // keyed by term + mode, so it is rebuilt lazily for the new term.
    this._cachedHighlightTerm = '';
    // Use _safeMarkForCheck: the data update above is safe, but the resulting DOM
    // render (innerHTML rewrites) must not destroy an active text selection.
    this._computeSearchMatchesChunked(() => { this._safeMarkForCheck(); });
  }

  /** Called when the regex mode toggle is clicked — forces recommit with the new mode. */
  onRegexModeChange(): void {
    this._committedSearchTerm = ''; // force recommit even if term is unchanged
    // No manual cache clear needed — keyed by term+text, old entries age out naturally.
    this._searchJumpIdx = null;
    this.commitSearch(this.searchTerm);
  }

  // ── Filtered lines (level + filter + search) — computed into cached fields ──

  /** Returns true when line `l` matches the current committed filter term or regex. */
  private lineMatchesFilter(l: ParsedLine): boolean {
    const term = this._committedFilterTerm;
    if (!term) return true;
    if (this._committedFilterRegexMode) {
      return this._compiledFilterRegExp?.test(l.raw) ?? false;
    }
    return l.rawLower.includes(term);
  }

  /** Returns true when line `l` matches the current committed search term or regex. */
  private lineMatchesSearch(l: ParsedLine): boolean {
    const term = this._committedSearchTerm;
    if (!term) return true;
    if (this._committedRegexMode) {
      return this._compiledSearchRegExp?.test(l.raw) ?? false;
    }
    return l.rawLower.includes(term);
  }

  /** Counts non-overlapping occurrences of the committed search term inside line `l`. */
  private _countOccurrences(l: ParsedLine): number {
    const term = this._committedSearchTerm;
    if (!term) return 0;
    if (this._committedRegexMode && this._compiledSearchRegExp) {
      const re = this._compiledSearchRegExpGI ?? new RegExp(this._compiledSearchRegExp.source, 'gi');
      return (l.raw.match(re) ?? []).length;
    }
    let count = 0, pos = 0;
    const hay = l.rawLower;
    const len = term.length || 1;
    while ((pos = hay.indexOf(term, pos)) !== -1) { count++; pos += len; }
    return count;
  }

  private computeFilteredLines(): void {
    ++this._filterVersion; // abort any in-flight _computeFilteredLinesChunked
    // Convert user-entered times to controller tz for comparison.
    // When logTimezone=true the user sees/enters profile-tz times, so we offset them back.
    const fromCmp   = this.toControllerTzStr(this.dateFilterFromStr);
    const toCmp     = this.toControllerTzStr(this.dateFilterToStr);
    const hasFilter = !!this._committedFilterTerm;
    const hasDate   = !!(fromCmp || toCmp);

    // Build and cache the level+date pool — reused by computeContextBlocks to avoid a duplicate scan.
    this._levelDatePool = this.allLines.filter(l => {
      if (!this.levelVisible(l.level)) return false;
      if (hasDate && l.timestampNormalized) {
        if (fromCmp && l.timestampNormalized < fromCmp) return false;
        // '\uffff' suffix ensures the whole last minute/second is included.
        if (toCmp && l.timestampNormalized > toCmp + '\uffff') return false;
      }
      return true;
    });

    this.filteredLines = hasFilter
      ? this._levelDatePool.filter(l => {
          const matches = this.lineMatchesFilter(l);
          // reverseFilter: keep lines that do NOT match the filter term
          return this.reverseFilter ? !matches : matches;
        })
      : this._levelDatePool;

    // ── Rebuild derived lookup structures from filteredLines ──────────────────
    const lm = new Map<string, number[]>();
    const fc: Record<string, number> = { error: 0, warn: 0, info: 0, debug: 0, trace: 0 };
    for (const l of this.filteredLines) {
      const key = l.level.toLowerCase();
      if (!lm.has(key)) lm.set(key, []);
      lm.get(key)!.push(l.globalIdx);
      if (key in fc) fc[key]++;
    }
    this.levelLineMap        = lm;
    this.filteredLevelCounts = fc;

    // Rebuild search matches against the updated visible line set.
    this.computeSearchMatches();
  }

  /** Rebuilds the search-match set and prev/next navigation arrays from the current filteredLines.
   *  Called by computeFilteredLines() and directly by commitSearch() (when filteredLines is unchanged). */
  private computeSearchMatches(): void {
    ++this._searchVersion; // abort any in-flight _computeSearchMatchesChunked
    this._matchLineSet.clear();

    if (this._boundaryKind) {
      const kind = this._boundaryKind;
      for (const l of this.filteredLines) {
        if (l.isStartupBoundary === kind) this._matchLineSet.add(l.globalIdx);
      }
    } else {
      const term = this._committedSearchTerm;
      if (term) {
        for (const l of this.filteredLines) {
          const matches = this.lineMatchesSearch(l);
          // reverseSearch: navigate/highlight lines that do NOT contain the search term
          if (this.reverseSearch ? !matches : matches) {
            this._matchLineSet.add(l.globalIdx);
          }
        }
      }
    }

    // Build sorted navigation index for prev/next search match.
    this._searchMatchIdxs = Array.from(this._matchLineSet).sort((a, b) => a - b);

    // Build per-occurrence positions for navigation.
    // Boundary mode: one stop per boundary line (no per-token occurrence counting).
    // In reverse mode non-matching lines have no occurrences, so one stop per line.
    // In normal mode a term appearing N times in a line contributes N stops.
    this._searchMatchPositions = [];
    if (this._boundaryKind) {
      for (const gi of this._searchMatchIdxs) {
        this._searchMatchPositions.push({ globalIdx: gi, occurrenceInLine: 0 });
      }
    } else {
      const term = this._committedSearchTerm;
      if (term) {
        for (const gi of this._searchMatchIdxs) {
          const l = this.allLines[gi];
          if (!l) continue;
          if (this.reverseSearch) {
            this._searchMatchPositions.push({ globalIdx: gi, occurrenceInLine: 0 });
          } else {
            const cnt = this._countOccurrences(l);
            for (let i = 0; i < cnt; i++) {
              this._searchMatchPositions.push({ globalIdx: gi, occurrenceInLine: i });
            }
          }
        }
      }
    }
  }

  /** Chunked async version of computeFilteredLines — only for user-triggered paths.
   *  Internal data-loading paths (processLogEntries, _finalizeAfterTrim, etc.) call
   *  computeFilteredLines() directly (synchronous) so their callers always see a complete result. */
  private _computeFilteredLinesChunked(onDone?: () => void): void {
    const myVersion = ++this._filterVersion;
    const fromCmp   = this.toControllerTzStr(this.dateFilterFromStr);
    const toCmp     = this.toControllerTzStr(this.dateFilterToStr);
    const hasFilter = !!this._committedFilterTerm;
    const hasDate   = !!(fromCmp || toCmp);

    const levelDatePool: ParsedLine[]  = [];
    const textFiltered: ParsedLine[]   = [];
    let offset = 0;

    const processChunk = () => {
      if (myVersion !== this._filterVersion || this.destroyed) return;
      const end = Math.min(offset + this.FILTER_CHUNK_SIZE, this.allLines.length);
      for (let i = offset; i < end; i++) {
        const l = this.allLines[i];
        if (!this.levelVisible(l.level)) continue;
        if (hasDate && l.timestampNormalized) {
          if (fromCmp && l.timestampNormalized < fromCmp) continue;
          if (toCmp && l.timestampNormalized > toCmp + '\uffff') continue;
        }
        levelDatePool.push(l);
        if (hasFilter) {
          const matches = this.lineMatchesFilter(l);
          if (this.reverseFilter ? !matches : matches) textFiltered.push(l);
        }
      }
      offset = end;
      if (offset < this.allLines.length) {
        setTimeout(processChunk, 0);
        return;
      }
      if (myVersion !== this._filterVersion || this.destroyed) return;

      this._levelDatePool = levelDatePool;
      this.filteredLines  = hasFilter ? textFiltered : levelDatePool;

      const lm = new Map<string, number[]>();
      const fc: Record<string, number> = { error: 0, warn: 0, info: 0, debug: 0, trace: 0 };
      for (const l of this.filteredLines) {
        const key = l.level.toLowerCase();
        if (!lm.has(key)) lm.set(key, []);
        lm.get(key)!.push(l.globalIdx);
        if (key in fc) fc[key]++;
      }
      this.levelLineMap        = lm;
      this.filteredLevelCounts = fc;

      this._safeMarkForCheck();
      this._computeSearchMatchesChunked(onDone);
    };
    setTimeout(processChunk, 0);
  }

  /** Chunked async version of computeSearchMatches — only for user-triggered search changes. */
  private _computeSearchMatchesChunked(onDone?: () => void): void {
    const myVersion   = ++this._searchVersion;
    const snapshot    = this.filteredLines; // snapshot; a sync computeFilteredLines mid-flight increments _searchVersion and aborts us
    const term        = this._committedSearchTerm;
    const boundaryKind = this._boundaryKind;

    if (!term && !boundaryKind) {
      this._matchLineSet         = new Set<number>();
      this._searchMatchIdxs      = [];
      this._searchMatchPositions = [];
      onDone?.();
      return;
    }

    const matchLineSet = new Set<number>();
    let offset = 0;

    const processChunk = () => {
      if (myVersion !== this._searchVersion || this.destroyed) return;
      const end = Math.min(offset + this.FILTER_CHUNK_SIZE, snapshot.length);
      for (let i = offset; i < end; i++) {
        const l = snapshot[i];
        if (boundaryKind) {
          if (l.isStartupBoundary === boundaryKind) matchLineSet.add(l.globalIdx);
        } else if (term) {
          const matches = this.lineMatchesSearch(l);
          if (this.reverseSearch ? !matches : matches) matchLineSet.add(l.globalIdx);
        }
      }
      offset = end;
      if (offset < snapshot.length) {
        setTimeout(processChunk, 0);
        return;
      }
      if (myVersion !== this._searchVersion || this.destroyed) return;

      this._matchLineSet      = matchLineSet;
      this._searchMatchIdxs   = Array.from(matchLineSet).sort((a, b) => a - b);

      this._searchMatchPositions = [];
      if (boundaryKind) {
        for (const gi of this._searchMatchIdxs) {
          this._searchMatchPositions.push({ globalIdx: gi, occurrenceInLine: 0 });
        }
      } else if (term) {
        for (const gi of this._searchMatchIdxs) {
          const l = this.allLines[gi];
          if (!l) continue;
          if (this.reverseSearch) {
            this._searchMatchPositions.push({ globalIdx: gi, occurrenceInLine: 0 });
          } else {
            const cnt = this._countOccurrences(l);
            for (let i = 0; i < cnt; i++) {
              this._searchMatchPositions.push({ globalIdx: gi, occurrenceInLine: i });
            }
          }
        }
      }
      onDone?.();
    };
    setTimeout(processChunk, 0);
  }

  /**
   * Converts a datetime-local input value (YYYY-MM-DDTHH:mm) from the display timezone
   * to the controller timezone for lexicographic comparison against `l.timestamp`.
   * When logTimezone=false the user enters controller-tz times directly — returned as-is.
   */
  private toControllerTzStr(inputStr: string): string {
    if (!inputStr) return '';
    const sourceTz = this.timeZone || this.request?.timeZone || '';
    if (this._useProfileTz && this.profileTz && sourceTz && this.profileTz !== sourceTz) {
      return moment.tz(inputStr, ['YYYY-MM-DDTHH:mm:ss', 'YYYY-MM-DDTHH:mm'], this.profileTz).tz(sourceTz).format('YYYY-MM-DDTHH:mm:ss');
    }
    return inputStr;
  }

  /**
   * Converts a raw log timestamp (controller tz) to a datetime-local input value
   * (YYYY-MM-DDTHH:mm) in the same timezone the user currently sees timestamps in.
   * Used when double-clicking a timestamp to populate the date filter.
   */
  private timestampToDatetimeLocal(raw: string): string {
    const offsetMatch = raw.match(/(Z|[+-]\d{2}(?::?\d{2})?)$/);
    const iso = raw.replace(',', '.').replace(/^(\d{4}-\d{2}-\d{2}) /, '$1T');
    if (offsetMatch) {
      const offset = offsetMatch[1];
      const normalizedIso = (offset !== 'Z' && offset.length === 3) ? iso + '00' : iso;
      const m = moment.parseZone(normalizedIso);
      if (this._useProfileTz && this.profileTz) {
        return m.tz(this.profileTz).format('YYYY-MM-DDTHH:mm:ss');
      }
      return m.utcOffset(m.utcOffset()).format('YYYY-MM-DDTHH:mm:ss');
    }
    const sourceTz = this.timeZone || this.request?.timeZone || '';
    if (sourceTz) {
      const m = moment.tz(iso, ['YYYY-MM-DDTHH:mm:ss.SSS', 'YYYY-MM-DDTHH:mm:ss'], sourceTz);
      if (this._useProfileTz && this.profileTz) {
        return m.tz(this.profileTz).format('YYYY-MM-DDTHH:mm:ss');
      }
      return m.format('YYYY-MM-DDTHH:mm:ss');
    }
    return iso.slice(0, 19);
  }

  private levelVisible(level: ParsedLine['level']): boolean {
    switch (level) {
      case 'INFO':  return this.filters.info;
      case 'WARN':  return this.filters.warn;
      case 'ERROR': return this.filters.error;
      case 'DEBUG': return this.filters.debug;
      case 'TRACE': return this.filters.trace;
      default: return true;
    }
  }

  // ── Context blocks (filter mode) ──────────────────────────────────────────

  /**
   * Builds context blocks for filter mode into the cached `contextBlocks` field.
   * Each matching line gets ±contextLines surrounding lines; overlapping windows
   * are merged so the DOM stays small.
   */
  private computeContextBlocks(): void {
    const term = this._committedFilterTerm;
    if (!term) { this.contextBlocks = []; return; }

    // Build the pool: level + date filtered, but NOT filter-text filtered.
    // We need non-matching lines to be present so they can appear as context
    // around matching lines. filteredLines already strips non-matches, so
    // using it would leave only match lines → all consecutive → one giant block.
    const fromCmp = this.toControllerTzStr(this.dateFilterFromStr);
    const toCmp   = this.toControllerTzStr(this.dateFilterToStr);
    const hasDate = !!(fromCmp || toCmp);
    // Reuse the pool built by computeFilteredLines when available; avoids a duplicate O(n) scan.
    const pool = this._levelDatePool ?? this.allLines.filter(l => {
      if (!this.levelVisible(l.level)) return false;
      if (hasDate && l.timestampNormalized) {
        if (fromCmp && l.timestampNormalized < fromCmp) return false;
        if (toCmp && l.timestampNormalized > toCmp + '\uffff') return false;
      }
      return true;
    });

    const matchPositions: number[] = [];
    for (let i = 0; i < pool.length; i++) {
      const matches = this.lineMatchesFilter(pool[i]);
      // reverseFilter: context blocks center on lines that do NOT match the filter term
      if (this.reverseFilter ? !matches : matches) matchPositions.push(i);
    }
    if (matchPositions.length === 0) { this.contextBlocks = []; return; }

    const windows: [number, number][] = [];
    for (const idx of matchPositions) {
      const start = Math.max(0, idx - this.contextLines);
      const end   = Math.min(pool.length - 1, idx + this.contextLines);
      if (windows.length > 0 && start <= windows[windows.length - 1][1] + 1) {
        windows[windows.length - 1][1] = Math.max(windows[windows.length - 1][1], end);
      } else {
        windows.push([start, end]);
      }
    }

    this.contextBlocks = windows.map(([start, end]) => ({
      startIdx: pool[start].globalIdx,
      lines: Array.from({ length: end - start + 1 }, (_, i) => ({
        line: pool[start + i],
        globalIdx: pool[start + i].globalIdx,
      })),
      collapsed: false,
    }));
  }

  isMatchLine(line: ParsedLine): boolean {
    return this._matchLineSet.has(line.globalIdx);
  }

  // ── Level stats ─────────────────────────────────────────────────────────────

  /**
   * Incrementally updates level stats for the newly appended chunk only.
   * Called with the slice [prevLength, allLines.length) — avoids O(n²) full re-scans.
   */
  private updateLevelStats(fromIdx: number): void {
    const c = this.levelCounts;
    for (let i = fromIdx; i < this.allLines.length; i++) {
      switch (this.allLines[i].level) {
        case 'ERROR': c['error']++; this.hasError = true; break;
        case 'WARN':  c['warn']++;  this.hasWarn  = true; break;
        case 'INFO':  c['info']++;  this.hasInfo  = true; break;
        case 'DEBUG': c['debug']++; this.hasDebug = true; break;
        case 'TRACE': c['trace']++; this.hasTrace = true; break;
        default:      c['other']++; break;
      }
    }
    // Trigger change detection by reassigning the object reference.
    this.levelCounts = { ...c };
    // Auto-default active line on first data arrival.
    if (this.activeLineIdx === null && this.allLines.length > 0) {
      this.activeLineIdx = 0;
    }
  }

  // ── Highlight ──────────────────────────────────────────────────────────────

  /** Highlighted HTML of a line, cached on the line itself: the same SafeHtml reference is returned
   *  until the search term/mode or the line text changes, so Angular does not rewrite innerHTML. */
  highlightLine(line: ParsedLine): SafeHtml {
    const key = (this._committedRegexMode ? 'r' : 'p') + '\x00' + this._committedSearchTerm;
    if (line.html === undefined || line.htmlKey !== key) {
      line.html = this.highlightText(line.text);
      line.htmlKey = key;
    }
    return line.html;
  }

  private highlightText(text: string): SafeHtml {
    const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const term = this._committedSearchTerm;
    let result: SafeHtml;
    if (!term) {
      result = this.sanitizer.bypassSecurityTrustHtml(escaped);
    } else {
      if (this._cachedHighlightTerm !== term || !this._cachedHighlightRegExp) {
        if (this._committedRegexMode) {
          // Use the user's regex directly (already validated in commitSearch).
          this._cachedHighlightRegExp = new RegExp(term, 'gi');
        } else {
          const safeRe = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          this._cachedHighlightRegExp = new RegExp(safeRe, 'gi');
        }
        this._cachedHighlightTerm = term;
      }
      result = this.sanitizer.bypassSecurityTrustHtml(
        escaped.replace(this._cachedHighlightRegExp, '<mark class="log-search-match">$&</mark>')
      );
    }
    return result;
  }

  // ── Order ID double-click detection ───────────────────────────────────────

  /**
   * On double-click inside the log body, detect if the cursor is within an
   * Order ID token and — if so — select the FULL token, copy it, and search.
   * Falls back to native browser selection when clicked outside an Order ID.
   */
  onLogBodyDblClick(event: MouseEvent): void {
    // Cancel any pending single-click activeLineIdx update so the DOM is not
    // re-rendered between the two clicks of the double-click gesture.
    clearTimeout(this._lineClickTimer);
    // ── Branch 1: timestamp double-click → populate date filter ─────────────
    const tsEl = (event.target as Element)?.closest('.log-ts') as HTMLElement | null;
    if (tsEl) {
      const lineEl = tsEl.closest('[data-lineidx]') as HTMLElement | null;
      if (lineEl) {
        const idx = Number(lineEl.getAttribute('data-lineidx'));
        const line = this.allLines[idx];
        if (line?.timestamp) {
          const inputVal = this.timestampToDatetimeLocal(line.timestamp);
          // Assignment rule: fill first empty → fill second empty → overwrite first
          if (!this.dateFilterFromStr) {
            this.dateFilterFromStr = inputVal;
          } else if (!this.dateFilterToStr) {
            this.dateFilterToStr = inputVal;
          } else {
            this.dateFilterFromStr = inputVal;
          }
          this.showDateFilter = true;
          this._dateFilterDebounce.next();
        }
      }
      return;
    }

    // ── Branch 2: Order ID double-click in .log-text ──────────────────────
    // All log lines now use [innerHTML] binding, so event.target reliably
    // lands on .log-text (or a <mark> inside it) in every mode.
    const textEl = (event.target as Element)?.closest('.log-text') as HTMLElement | null;
    if (!textEl) return;  // clicked on level badge, timestamp, or line padding — ignore

    const fullText = textEl.textContent || '';
    if (!fullText.includes('#')) return;  // no Order IDs possible in this line

    // Resolve the caret position using the click coordinates against the CURRENT
    // live DOM. This is more reliable than sel.getRangeAt(0) whose startContainer
    // may reference a stale (detached) text node if Angular re-rendered the line
    // (via the 250ms onLineClick timer) between the first click and the dblclick.
    let charOffset = 0;
    try {
      let container: Node | null = null;
      let nodeOffset = 0;
      if ((document as any).caretRangeFromPoint) {
        // Chromium / Safari / Edge
        const cr: Range = (document as any).caretRangeFromPoint(event.clientX, event.clientY);
        if (cr) { container = cr.startContainer; nodeOffset = cr.startOffset; }
      } else if ((document as any).caretPositionFromPoint) {
        // Firefox
        const cp = (document as any).caretPositionFromPoint(event.clientX, event.clientY);
        if (cp) { container = cp.offsetNode; nodeOffset = cp.offset; }
      }
      if (container && textEl.contains(container)) {
        const preRange = document.createRange();
        preRange.setStart(textEl, 0);
        preRange.setEnd(container, nodeOffset);
        charOffset = preRange.toString().length;
      } else {
        // Fallback: use the browser word-selection range (may be stale in rare cases)
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return;
        const r = sel.getRangeAt(0);
        const preRange = document.createRange();
        preRange.setStart(textEl, 0);
        preRange.setEnd(r.startContainer, r.startOffset);
        charOffset = preRange.toString().length;
      }
    } catch {
      return;
    }

    const match = extractOrderId(fullText, charOffset);

    // Not inside an Order ID — leave browser word selection as-is
    if (!match) return;

    // Override browser selection with the full Order ID span
    const domRange = buildRangeInElement(textEl, match.start, match.end);
    const sel = window.getSelection();
    if (domRange && sel) {
      sel.removeAllRanges();
      sel.addRange(domRange);
    }

    // Copy to clipboard
    navigator.clipboard.writeText(match.id).then(() => {
      this.showCopyFeedback(match.id);
    }).catch(() => {
      const el = document.createElement('textarea');
      el.value = match.id;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      this.showCopyFeedback(match.id);
    });

    // Push the order ID into the active pipeline without changing inputMode
    this.unifiedTerm = match.id;
    if (this.inputMode === 'filter') {
      this.filterTerm = match.id;
      this.commitFilter(match.id);
    } else {
      this.searchTerm = match.id;
      this.commitSearch(match.id);
      this.logSearch.setTerm(match.id);
    }
  }

  copiedOrderId: string | null = null;
  activeLineIdx: number | null = null;
  private copyFeedbackTimer?: ReturnType<typeof setTimeout>;
  private _lineClickTimer?: ReturnType<typeof setTimeout>;

  /**
   * Deferred single-click handler for log lines.
   * The 250ms delay lets the browser fire `dblclick` first so we can cancel
   * the activeLineIdx update — preventing a mid-gesture re-render that would
   * destroy the text nodes the browser needs for its word-selection.
   */
  onLineClick(idx: number): void {
    clearTimeout(this._lineClickTimer);
    this._lineClickTimer = setTimeout(() => {
      this.activeLineIdx = idx;
      // Only trigger full change detection when the user has no active text selection.
      // If there is a selection, update the active class directly via DOM to avoid
      // re-evaluating [innerHTML] bindings which would recreate text nodes and clear it.
      const sel = window.getSelection();
      if (sel && sel.toString().length > 0) {
        const body = this.logBodyRef?.nativeElement;
        if (body) {
          body.querySelectorAll('.log-line--active').forEach(el => el.classList.remove('log-line--active'));
          body.querySelector(`[data-lineidx="${idx}"]`)?.classList.add('log-line--active');
        }
      } else {
        this.cdr.markForCheck();
      }
    }, 250);
  }

  private showCopyFeedback(id: string): void {
    this.copiedOrderId = id;
    this.cdr.markForCheck();
    if (this.copyFeedbackTimer) clearTimeout(this.copyFeedbackTimer);
    this.copyFeedbackTimer = setTimeout(() => { this.copiedOrderId = null; this.cdr.markForCheck(); }, 2000);
  }

  // ── Navigation ─────────────────────────────────────────────────────────────

  /**
   * Navigate within `level` using the given direction (or remembered direction if omitted).
   * Auto-enables the level filter if hidden, then defers DOM work one render cycle.
   */
  jumpToLevel(level: string, direction?: 'next' | 'prev'): void {
    const dir: 'next' | 'prev' = direction ?? (this.levelLastDir.get(level) ?? 'next');

    if (!this.levelVisible(level.toUpperCase() as ParsedLine['level'])) {
      // Re-enable the filter first — Angular needs one render cycle before we can query the DOM.
      (this.filters as any)[level] = true;
      this.computeFilteredLines();
      setTimeout(() => this._doJump(level, dir), 0);
      return;
    }

    this._doJump(level, dir);
  }

  /** Performs the actual scroll + state update. Split out so it can be deferred after re-render. */
  private _doJump(level: string, dir: 'next' | 'prev'): void {
    const el = this.logBodyRef?.nativeElement;
    if (!el) return;
    this._noteUserScrollIntent(1000); // smooth scrollIntoView: a jump up pauses follow-tail like scrolling up

    // Use the pre-built index (no querySelectorAll full scan) — O(log n) binary search.
    const lineIdxs = this.levelLineMap.get(level);
    if (!lineIdxs || lineIdxs.length === 0) return;

    let arrIdx: number;

    if (this.activeLineIdx !== null) {
      // Primary path: navigate relative to the currently highlighted line.
      const anchor = this.activeLineIdx;
      if (dir === 'next') {
        const found = lineIdxs.findIndex(gi => gi > anchor);
        arrIdx = found !== -1 ? found : 0;
      } else {
        let found = -1;
        for (let i = lineIdxs.length - 1; i >= 0; i--) {
          if (lineIdxs[i] < anchor) { found = i; break; }
        }
        arrIdx = found !== -1 ? found : lineIdxs.length - 1;
      }
    } else {
      const storedIdx = this.levelJumpIndices.get(level);
      if (storedIdx !== undefined) {
        // Subsequent navigation without an active line — step forward/back.
        arrIdx = dir === 'next'
          ? (storedIdx + 1) % lineIdxs.length
          : (storedIdx - 1 + lineIdxs.length) % lineIdxs.length;
      } else {
        // First-ever navigation — anchor to viewport midpoint (DOM read once only).
        const domTargets = Array.from(el.querySelectorAll<HTMLElement>(`.log-line-${level}`));
        const scrollMid = el.scrollTop + el.clientHeight / 2;
        if (dir === 'next') {
          const found = domTargets.findIndex(t => t.offsetTop >= scrollMid);
          arrIdx = found !== -1 ? found : 0;
        } else {
          let found = -1;
          for (let i = domTargets.length - 1; i >= 0; i--) {
            if (domTargets[i].offsetTop <= scrollMid) { found = i; break; }
          }
          arrIdx = found !== -1 ? found : domTargets.length - 1;
        }
      }
    }

    // Targeted attribute selector — no full DOM traversal.
    const targetGlobalIdx = lineIdxs[arrIdx];
    const targetEl = el.querySelector<HTMLElement>(`[data-lineidx="${targetGlobalIdx}"]`);
    targetEl?.scrollIntoView({ block: 'center', behavior: 'smooth' });

    // Reset other levels' counters so their indicators revert to totals.
    for (const k of Array.from(this.levelJumpIndices.keys())) {
      if (k !== level) this.levelJumpIndices.delete(k);
    }
    this.levelJumpIndices.set(level, arrIdx);
    this.levelLastDir.set(level, dir);
    this.activeLineIdx = targetGlobalIdx;
    this._safeMarkForCheck();
  }

  /** Returns `"N/total"` when navigation has started for `level`, otherwise `"total"`.
   *  Denominator uses filteredLevelCounts so it reflects only currently visible lines. */
  levelOccurrenceLabel(level: string): string {
    const total = this.filteredLevelCounts[level] ?? 0;
    const idx = this.levelJumpIndices.get(level);
    if (idx === undefined) return String(total);
    return `${idx + 1}/${total}`;
  }

  /** Returns the search match navigation label: "3/47" when navigating, "47" otherwise.
   *  The denominator counts individual match tokens (not lines). */
  get searchMatchLabel(): string {
    const total = this._searchMatchPositions.length;
    if (total === 0) return '0';
    if (this._searchJumpIdx === null) return String(total);
    return `${this._searchJumpIdx + 1}/${total}`;
  }

  /** Total number of individual search-term occurrences across all matching lines. */
  get searchMatchCount(): number { return this._searchMatchPositions.length; }

  /** Navigate to the next or previous individual search-term occurrence.
   *  A single line that contains the term twice counts as two separate stops. */
  jumpToSearchMatch(dir: 'next' | 'prev'): void {
    this._lastSearchDir = dir;
    this._noteUserScrollIntent(1000); // smooth scrollIntoView: a jump up pauses follow-tail like scrolling up
    const el = this.logBodyRef?.nativeElement;
    const positions = this._searchMatchPositions;
    if (!el || positions.length === 0) return;

    let posIdx: number;
    // Determine whether the previous jump position still corresponds to the currently
    // active line. If the user clicked a different line since the last navigation,
    // activeLineIdx will differ from positions[_searchJumpIdx].globalIdx, so we
    // must re-anchor from activeLineIdx rather than blindly stepping from _searchJumpIdx.
    const jumpStillMatchesActiveLine =
      this._searchJumpIdx !== null &&
      positions[this._searchJumpIdx]?.globalIdx === this.activeLineIdx;

    if (jumpStillMatchesActiveLine) {
      // Continue stepping from where we left off.
      posIdx = dir === 'next'
        ? (this._searchJumpIdx! + 1) % positions.length
        : (this._searchJumpIdx! - 1 + positions.length) % positions.length;
    } else if (this.activeLineIdx !== null) {
      // First navigation, or user clicked a different line — re-anchor.
      const anchor = this.activeLineIdx;
      if (dir === 'next') {
        const found = positions.findIndex(p => p.globalIdx >= anchor);
        posIdx = found !== -1 ? found : 0;
      } else {
        let found = -1;
        for (let i = positions.length - 1; i >= 0; i--) {
          if (positions[i].globalIdx <= anchor) { found = i; break; }
        }
        posIdx = found !== -1 ? found : positions.length - 1;
      }
    } else {
      posIdx = dir === 'next' ? 0 : positions.length - 1;
    }

    const { globalIdx: targetGlobalIdx, occurrenceInLine } = positions[posIdx];

    // In filter mode: ensure the block containing this match is expanded.
    if (this.filterMode && this._committedFilterTerm) {
      for (const block of this.contextBlocks) {
        if (block.collapsed && block.lines.some(e => e.globalIdx === targetGlobalIdx)) {
          block.collapsed = false;
          break;
        }
      }
    }

    this._searchJumpIdx = posIdx;
    this.activeLineIdx  = targetGlobalIdx;
    this._safeMarkForCheck();
    // After Angular renders any newly-expanded blocks, focus the exact <mark> occurrence.
    setTimeout(() => {
      el.querySelectorAll<HTMLElement>('mark.log-search-match--focused')
        .forEach(m => m.classList.remove('log-search-match--focused'));
      const lineEl = el.querySelector<HTMLElement>(`[data-lineidx="${targetGlobalIdx}"]`);
      const marks  = lineEl?.querySelectorAll<HTMLElement>('mark.log-search-match');
      const markEl = marks?.[occurrenceInLine];
      if (markEl) {
        markEl.classList.add('log-search-match--focused');
        markEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
      } else {
        lineEl?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }, 0);
  }

  scrollToTop(): void {
    const el = this.logBodyRef?.nativeElement;
    if (el) {
      this._noteUserScrollIntent(); // the top button is a user scroll
      el.scrollTop = 0;
      if (this.filteredLines.length > 0) {
        this.activeLineIdx = this.filteredLines[0].globalIdx;
      }
    }
  }

  /** `byUser`: the "end of page" button — always scrolls; automatic follow-tail scrolls are skipped
   *  while the user is scrolling up or has paused follow-tail, so they never pull the user back down. */
  scrollToBottom(byUser = false): void {
    const el = this.logBodyRef?.nativeElement;
    if (el) {
      if (byUser) {
        this._scrollUpIntentUntil = 0;
      }
      clearTimeout(this._scrollToBottomTimer);
      this._scrollToBottomTimer = setTimeout(() => {
        this._scrollToBottomTimer = undefined;
        if (!byUser && (this._userLeftBottom || this._isScrollingUp)) return;
        el.scrollTop = el.scrollHeight;
        // Explicit sync — if scrollTop was already at its maximum the browser clamps
        // silently with no scroll event, leaving _atBottom stale at false.
        this._atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 150;
      }, 0);
      if (this.filteredLines.length > 0) {
        this.activeLineIdx = this.filteredLines[this.filteredLines.length - 1].globalIdx;
      }
    }
  }

  toggleFollowTail(): void {
    this.followTail = !this.followTail;
    if (this.followTail) {
      this._userLeftBottom = false;
      this._pollErrorCount = 0;
      this.scrollToBottom(true); // switching follow-tail on is a user action: always go to the end
      this.scheduleNextPoll(0); // start following at once
    } else {
      this.clearPollTimer();
    }
  }

  onForceEnabledChange(): void {
    if (this.forceEnabled && (this.dateToReached || this.numOfLinesReached) && this.followTail && !this._userLeftBottom) {
      this.scheduleNextPoll();
    }
  }

  /** True when timestamps should be converted to the user profile tz; false = stay in Controller tz.
   *  Respects the per-window _tzOverride before falling back to the global logTimezone preference. */
  private get _useProfileTz(): boolean {
    if (this._tzOverride === 'profile')  return true;
    if (this._tzOverride === 'original') return false;
    return this.logTimezone;
  }

  /** Toggle between profile tz and original (Controller/Agent) tz for this window. */
  toggleTzMode(): void {
    if (this._useProfileTz) {
      // Currently showing profile tz → switch to original
      this._tzOverride = 'original';
    } else {
      // Currently showing original tz → switch to profile (or preference-driven if profile is set)
      this._tzOverride = this.profileTz ? 'profile' : null;
    }
    this._tsVersion++; // re-format cached line timestamps in the new timezone

    // Recompute date filter comparisons in case user has an active filter.
    this._dateFilterDebounce.next();
    this.cdr.markForCheck();
  }

  get displayTz(): string {
    const controllerTz = this.timeZone || this.request?.timeZone || '';
    if (this._useProfileTz) {
      return this.profileTz || controllerTz;
    }
    return controllerTz;
  }

  /** True when this window is currently showing timestamps in the original Controller/Agent tz. */
  get isOriginalTzMode(): boolean {
    return !this._useProfileTz;
  }

  /** True only when profile TZ and controller TZ are both set and differ — the toggle has no effect otherwise. */
  get showTzToggle(): boolean {
    const controllerTz = this.timeZone || this.request?.timeZone || '';
    return !!(controllerTz && this.profileTz && this.profileTz !== controllerTz);
  }

  /** Repeat the last used search direction on Enter — default is 'next'. */
  onSearchEnter(): void {
    if (this.inputMode === 'search' && this.searchMatchCount > 0) {
      this.jumpToSearchMatch(this._lastSearchDir);
    }
  }

  /** Toggle context-lines display on/off for filter mode. */
  toggleContextMode(): void {
    this.contextMode = !this.contextMode;
    this.cdr.markForCheck();
  }

  /** Formatted timestamp of a line, cached on the line until the displayed timezone changes —
   *  avoids a moment parse/format per line on every change detection. */
  lineTimestamp(line: ParsedLine): string {
    if (line.tsDisplay === undefined || line.tsVersion !== this._tsVersion) {
      line.tsDisplay = this.formatTimestamp(line.timestamp);
      line.tsVersion = this._tsVersion;
    }
    return line.tsDisplay;
  }

  formatTimestamp(raw: string): string {
    if (!raw) return raw;
    // If the timestamp carries an embedded tz offset (Z, +02, +0530), convert directly
    // using that offset — the response timezone field is irrelevant for these lines.
    const offsetMatch = raw.match(/(Z|[+-]\d{2}(?::?\d{2})?)$/);
    if (offsetMatch) {
      const offset = offsetMatch[1];
      const iso = raw.replace(',', '.').replace(/^(\d{4}-\d{2}-\d{2}) /, '$1T');
      // Normalize +HH (no minutes, length 3) to +HHMM so moment.parseZone parses correctly.
      const normalizedIso = (offset !== 'Z' && offset.length === 3) ? iso + '00' : iso;
      const m = moment.parseZone(normalizedIso);
      if (this._useProfileTz && this.profileTz) {
        return m.tz(this.profileTz).format('YYYY-MM-DD HH:mm:ss');
      }
      return m.format('YYYY-MM-DD HH:mm:ssZ');
    }
    // No offset in timestamp — use the controller/agent timezone from the response.
    const iso = raw.replace(',', '.').replace(/^(\d{4}-\d{2}-\d{2}) /, '$1T');
    const sourceTz = this.timeZone || this.request?.timeZone || '';
    if (sourceTz) {
      if (this._useProfileTz && this.profileTz) {
        return moment.tz(iso, ['YYYY-MM-DDTHH:mm:ss.SSS', 'YYYY-MM-DDTHH:mm:ss'], sourceTz).tz(this.profileTz).format('YYYY-MM-DD HH:mm:ss');
      } else {
        return moment.tz(iso, ['YYYY-MM-DDTHH:mm:ss.SSS', 'YYYY-MM-DDTHH:mm:ss'], sourceTz).format('YYYY-MM-DD HH:mm:ssZ');
      }
    }
    return iso.replace('T', ' ').slice(0, 23);
  }

  private static readonly LEVEL_BORDER: Partial<Record<ParsedLine['level'], string>> = {
    INFO:  'var(--blue)',
    WARN:  'var(--orange)',
    ERROR: 'var(--red)',
    DEBUG: 'var(--mangenta)',
    TRACE: 'var(--dimgrey)',
  };

  lineBorderColor(level: ParsedLine['level']): string {
    return LogConsoleComponent.LEVEL_BORDER[level] ?? 'transparent';
  }

  // ── HTTP ───────────────────────────────────────────────────────────────────

  fetchLog(): void {
    if (this.isLoading) return;
    this.isLoading = true;
    const apiUrl = this.getApiUrl();
    this.coreService.post(apiUrl, this.buildRequest()).subscribe({
      next: (res: any) => {
        if (this.destroyed) return;
        const entries: {key: string, line: string}[] = res.logLines || [];
        this.processLogEntries(entries);
        this.logToken = res.logToken || null;
        if (entries.length > 0) {
          this.firstKey = entries[0].key || null;
          this.lastKey  = entries[entries.length - 1].key || null;
        }
        this.lastLogLineReached  = !!res.lastLogLineReached;
        this.dateToReached       = !!res.dateToReached;
        this.numOfLinesReached   = !!res.numOfLinesReached;
        this.firstLogLineReached = false;
        if ((res.timeZone || '') !== this.timeZone) {
          this.timeZone = res.timeZone || '';
          this._tsVersion++; // lines parsed before the timezone was known are re-formatted
        }
        if (!this.request?.dateTo && !this.request?.numOfLines) {
          this.forceEnabled = true;
        }
        this.isLoading = false;
        this._setPollDelayAfterResponse(entries.length);
        this.scheduleNextPoll();
        this._safeMarkForCheck();
      },
      error: () => {
        this.isLoading = false;
        this._safeMarkForCheck();
      }
    });
  }

  fetchNext(): void {
    if (!this.lastKey || this.isLoadingNext || this.lastLogLineReached) return;
    if ((this.dateToReached || this.numOfLinesReached) && !this.forceEnabled) return;
    this.isLoadingNext = true;
    const body: any = { logToken: this.logToken, key: this.lastKey };
    const limit = this.numOfNextLogLines;
    if (limit) body.limit = limit;
    if (this.forceEnabled && (this.dateToReached || this.numOfLinesReached)) body.force = true;
    this._activePollSub = this.coreService.post(this.getNextApiUrl(), body).subscribe({
      next: (res: any) => {
        this._activePollSub = undefined;
        if (this.destroyed) return;
        const entries: {key: string, line: string}[] = res.logLines || [];
        this.lastLogLineReached  = !!res.lastLogLineReached;
        this.dateToReached       = !!res.dateToReached;
        this.numOfLinesReached   = !!res.numOfLinesReached;
        this._setPollDelayAfterResponse(entries.length);
        if (entries.length > 0) {
          this.lastKey = entries[entries.length - 1].key || this.lastKey;
          this.processLogEntries(entries, () => {
            this.trimBuffer('top');
            this.isLoadingNext = false;
            this.scheduleNextPoll();
            this._safeMarkForCheck();
          });
        } else {
          this.isLoadingNext = false;
          this.scheduleNextPoll();
          this._safeMarkForCheck();
        }
      },
      error: () => {
        this._activePollSub = undefined;
        this.isLoadingNext = false;
        this._schedulePollAfterError();
        this._safeMarkForCheck();
      }
    });
  }

  fetchPrev(): void {
    if (!this.firstKey || this.isLoadingPrev || this.firstLogLineReached) return;
    // Scrolling up means the user wants to inspect older content — stop follow tail
    // so the poll timer does not append new lines and jump the view back to the bottom.
    if (this.followTail) {
      this.followTail = false;
      this.clearPollTimer();
    }
    this.isLoadingPrev = true;
    const body: any = { logToken: this.logToken, key: this.firstKey };
    const limit = this.numOfNextLogLines;
    if (limit) body.limit = limit;
    this.coreService.post(this.getPrevApiUrl(), body).subscribe({
      next: (res: any) => {
        if (this.destroyed) return;
        const entries: {key: string, line: string}[] = res.logLines || [];
        if (entries.length > 0) {
          this.firstKey = entries[0].key || this.firstKey;
          this.prependLogEntries(entries, () => {
            this.firstLogLineReached = !!res.firstLogLineReached;
            this._safeMarkForCheck();
            // Defer trim to after the scroll-restore setTimeout fires so Angular renders
            // the prepend-only state first — giving the restore a correct scrollHeight delta.
            // isLoadingPrev stays true across both timeouts, blocking any re-trigger.
            setTimeout(() => {
              this.trimBuffer('bottom');
              this.isLoadingPrev = false;
              this._safeMarkForCheck();
            }, 0);
          });
        } else {
          this.firstLogLineReached = !!res.firstLogLineReached;
          this.isLoadingPrev = false;
          this._safeMarkForCheck();
        }
      },
      error: () => {
        this.isLoadingPrev = false;
        this._safeMarkForCheck();
      }
    });
  }

  fetchRunning(): void {
    if (!this.lastKey || this.isLoadingNext || this.isLoadingPrev || this.isLogComplete) return;
    if ((this.dateToReached || this.numOfLinesReached) && !this.forceEnabled) return;
    this.isLoadingNext = true;
    const body: any = { logToken: this.logToken, key: this.lastKey };
    const limit = this.numOfNextLogLines;
    if (limit) body.limit = limit;
    if (this.forceEnabled && (this.dateToReached || this.numOfLinesReached)) body.force = true;
    const requestStart = Date.now();
    this._activePollSub = this.coreService.post(this.getRunningApiUrl(), body).subscribe({
      next: (res: any) => {
        this._activePollSub = undefined;
        if (this.destroyed) return;
        const entries: {key: string, line: string}[] = res.logLines || [];
        if (res.logToken) this.logToken = res.logToken;
        this.isLogComplete     = res.isComplete === true;
        this.dateToReached     = !!res.dateToReached;
        this.numOfLinesReached = !!res.numOfLinesReached;
        this._setPollDelayAfterResponse(entries.length, Date.now() - requestStart);
        if (entries.length > 0) {
          this.lastKey = entries[entries.length - 1].key || this.lastKey;
          this.processLogEntries(entries, () => {
            this.trimBuffer('top');
            this.isLoadingNext = false;
            this.scheduleNextPoll();
            this._safeMarkForCheck();
          });
        } else {
          this.isLoadingNext = false;
          this.scheduleNextPoll();
          this._safeMarkForCheck();
        }
      },
      error: () => {
        this._activePollSub = undefined;
        this.isLoadingNext = false;
        this._schedulePollAfterError();
        this._safeMarkForCheck();
      }
    });
  }

  download(): void {
    this.isDownloading = true;
    const type = this.request?.type || 'controller';
    const downloadUrl = this.getDownloadApiUrl();
    this.coreService.download(downloadUrl, this.buildRequest(), '', () => {
      this.isDownloading = false;
      this.cdr.markForCheck();
    });
  }

  reload(): void {
    this.clearPollTimer();
    this.allLines = [];
    this.filteredLines = [];
    this.contextBlocks = [];
    this.levelCounts         = { error: 0, warn: 0, info: 0, debug: 0, trace: 0, other: 0 };
    this.filteredLevelCounts = { error: 0, warn: 0, info: 0, debug: 0, trace: 0 };
    this.hasInfo = this.hasWarn = this.hasError = this.hasDebug = this.hasTrace = false;
    this.logToken = null;
    this.firstKey = null;
    this.lastKey  = null;
    this.lastLogLineReached  = false;
    this.firstLogLineReached = false;
    this.isLogComplete     = false;
    this.dateToReached     = false;
    this.numOfLinesReached = false;
    this.isLoadingNext = false;
    this.isLoadingPrev = false;
    this.activeLineIdx = null;
    this._userLeftBottom = false;
    this._pollErrorCount = 0;
    this._nextPollDelay = this.POLL_INTERVAL_MS;
    this.levelJumpIndices.clear();
    this.levelLastDir.clear();
    this.levelLineMap.clear();
    this._matchLineSet.clear();
    this._searchMatchIdxs = [];
    this._searchMatchPositions = [];
    this._searchJumpIdx = null;
    this.fetchLog();
  }

  // ── Private helpers ────────────────────────────────────────────────────────

  /** Calls markForCheck() immediately when no selection is active; otherwise defers
   *  using requestAnimationFrame to avoid destroying innerHTML text nodes mid-drag. */
  private _safeMarkForCheck(): void {
    if (this._userSelecting) {
      requestAnimationFrame(() => {
        if (!this.destroyed) this.cdr.markForCheck();
      });
    } else {
      this.cdr.markForCheck();
    }
  }

  /** Schedules the next follow-tail poll after `delayMs` (default: the delay chosen by the last response). */
  private scheduleNextPoll(delayMs: number = this._nextPollDelay): void {
    this.clearPollTimer();
    // While a trim re-index is running, _finalizeAfterTrim() schedules the poll once the
    // buffer is consistent again — polling earlier could append lines mid re-index.
    if (this._isProcessingTrim) return;
    const limitReached   = this.dateToReached || this.numOfLinesReached;
    const canPollNext    = this.followTail && !this._userLeftBottom && !this.lastLogLineReached && (!limitReached || this.forceEnabled) && !!this.logToken && !!this.lastKey;
    const canPollRunning = this.followTail && !this._userLeftBottom && this.lastLogLineReached  && !this.isLogComplete && (!limitReached || this.forceEnabled) && !!this.logToken && !!this.lastKey;
    if (canPollNext || canPollRunning) {
      this.pollTimer = setTimeout(() => {
        // Do not poll while the user is selecting text (pointer still down). A selection that is
        // left behind (e.g. after double-clicking an Order ID) no longer blocks follow-tail:
        // existing rows keep their cached HTML, so new lines do not rewrite the selected text.
        if (this._userSelecting && this._pointerDownInBody) {
          this.scheduleNextPoll(this.POLL_INTERVAL_MS); // reschedule and try again after another interval (never 0: no busy loop)
          return;
        }
        if (this.destroyed) return;
        const lr = this.dateToReached || this.numOfLinesReached;
        if (!this.lastLogLineReached && (!lr || this.forceEnabled) && this.logToken && this.lastKey) {
          this.fetchNext();
        } else if (this.lastLogLineReached && !this.isLogComplete && (!lr || this.forceEnabled) && this.logToken && this.lastKey) {
          this.fetchRunning();
        }
      }, delayMs);
    }
  }

  /** Next-poll delay after a successful response: no wait while lines are still coming in. */
  private _setPollDelayAfterResponse(numOfLines: number, longPollMs?: number): void {
    this._pollErrorCount = 0;
    if (numOfLines > 0) {
      this._nextPollDelay = 0;
    } else if (longPollMs !== undefined && longPollMs >= this.LONG_POLL_MIN_MS) {
      // An empty /log/running answer after the API waited for new lines: ask again at once.
      this._nextPollDelay = 0;
    } else {
      this._nextPollDelay = this.POLL_INTERVAL_MS;
    }
  }

  /** A failed poll (e.g. a gateway timeout on the long poll) retries with backoff (3 s doubling, at most
   *  30 s) for as long as follow-tail is on, instead of stopping follow-tail. */
  private _schedulePollAfterError(): void {
    if (!this.followTail) return;
    this._pollErrorCount++;
    this._nextPollDelay = Math.min(this.POLL_INTERVAL_MS * Math.pow(2, Math.min(this._pollErrorCount, 5) - 1), this.MAX_POLL_BACKOFF_MS);
    this.scheduleNextPoll();
  }

  private clearPollTimer(): void {
    if (this.pollTimer !== undefined) {
      clearTimeout(this.pollTimer);
      this.pollTimer = undefined;
    }
  }

  private cancelActivePollFetch(): void {
    if (this._activePollSub) {
      this._activePollSub.unsubscribe();
      this._activePollSub = undefined;
      this.isLoadingNext = false;
    }
  }

  private processLogEntries(entries: {key: string, line: string}[], onComplete?: () => void): void {
    // One chunk per default /next response (1000 lines): each chunk costs a full filter pass and a
    // render, so fewer, larger chunks are cheaper; parsing 1000 lines takes only a few milliseconds.
    const CHUNK_SIZE = 1000;
    let offset = 0;

    const processChunk = () => {
      if (this.destroyed) return;
      const end = Math.min(offset + CHUNK_SIZE, entries.length);
      const prevLength = this.allLines.length;
      for (let i = offset; i < end; i++) {
        const entry = entries[i];
        const cleaned = entry.line.replace(/\r?\n$/, '');
        if (!cleaned.trim()) continue;
        const parsed = parseLine(cleaned);
        if (!parsed.timestamp && this.allLines.length > 0) {
          const prev = this.allLines[this.allLines.length - 1];
          prev.text += '\n' + parsed.text;
          prev.raw  += '\n' + parsed.raw;
          // Append only the lowercased new part; re-lowercasing the whole entry is O(n²) for long stack traces.
          prev.rawLower += '\n' + parsed.rawLower;
          prev.html = undefined; // text changed: rebuild the cached highlight HTML
          prev.key = entry.key;
        } else {
          parsed.key = entry.key;
          parsed.globalIdx = this.allLines.length;
          if (parsed.raw.includes('StartUp')) {
            if (STARTUP_START_RE.test(parsed.raw))      parsed.isStartupBoundary = 'START';
            else if (STARTUP_STOP_RE.test(parsed.raw))  parsed.isStartupBoundary = 'STOP';
          }
          this.allLines.push(parsed);
        }
      }
      offset = end;
      const isLastChunk = offset >= entries.length;
      // Incremental stats: only scan the newly appended lines.
      this.updateLevelStats(prevLength);
      this.computeFilteredLines();
      // Context blocks are O(n) full scan — only recompute on the final chunk.
      if (isLastChunk) {
        this.computeContextBlocks();
        // Scroll to last new line whenever follow-tail is on and viewport is at the bottom.
        if (this.followTail && !this._userLeftBottom && this.filteredLines.length > 0) {
          this.scrollToBottom();
        }
        onComplete?.();
      } else {
        setTimeout(processChunk, 0);
      }
      this._safeMarkForCheck();
    };

    processChunk();
  }

  /**
   * Trims `allLines` to `request.numOfLines` after a fetch, removing lines from
   * the direction opposite to the fetch so the buffer stays at a fixed size.
   *
   * direction='top'    → trim from the TOP (called after fetchNext/append at bottom)
   * direction='bottom' → trim from the BOTTOM (called after fetchPrev/prepend at top)
   */
  private trimBuffer(direction: 'top' | 'bottom'): void {
    const maxLines = this.maxLogLines;
    if (!maxLines || this.allLines.length <= maxLines) return;
    const excess = this.allLines.length - maxLines;

    if (direction === 'top') {
      // Subtract stats and evict highlight cache entries before splicing — O(excess).
      this._subtractLevelStats(0, excess);
      this._evictHighlightCache(0, excess);
      // Remove oldest (top) lines after appending newer lines at bottom.
      this.allLines.splice(0, excess);
      // Keep activeLineIdx in sync; null it out if the active line was trimmed.
      if (this.activeLineIdx !== null) {
        this.activeLineIdx = this.activeLineIdx < excess ? null : this.activeLineIdx - excess;
      }
      // Update firstKey to the new first line and signal older lines exist above.
      this.firstKey = this.allLines[0]?.key || null;
      this.firstLogLineReached = false;
      // Cancel any pending scrollToBottom — re-fired in _finalizeAfterTrim once DOM settles,
      // preventing a stale scrollHeight scroll event from firing during re-index.
      clearTimeout(this._scrollToBottomTimer);
      this._scrollToBottomTimer = undefined;
      // Re-index in 500-line chunks to spread the O(n) cost across frames.
      // To undo: remove this call + _reindexThenFinalize() + _finalizeAfterTrim(),
      //          restore the for-loop here, and move _finalizeAfterTrim() body inline.
      this._isProcessingTrim = true;
      this._reindexThenFinalize();
    } else {
      // Subtract stats and evict highlight cache entries before splicing — O(excess).
      this._subtractLevelStats(this.allLines.length - excess, this.allLines.length);
      this._evictHighlightCache(this.allLines.length - excess, this.allLines.length);
      // Remove newest (bottom) lines after prepending older lines at top.
      this.allLines.splice(this.allLines.length - excess, excess);
      // No re-indexing needed — top lines retain their globalIdx values.
      if (this.activeLineIdx !== null && this.activeLineIdx >= this.allLines.length) {
        this.activeLineIdx = this.allLines.length - 1;
      }
      // Update lastKey to the new last line and signal newer lines exist below.
      this.lastKey = this.allLines[this.allLines.length - 1]?.key || null;
      this.lastLogLineReached = false;
      this.dateToReached = false;
      this.numOfLinesReached = false;
      this._finalizeAfterTrim();
    }
  }

  // Splits the O(n) re-index loop into 500-line chunks, then calls _finalizeAfterTrim().
  private _reindexThenFinalize(): void {
    const CHUNK_SIZE = 500;
    let offset = 0;
    const processChunk = () => {
      if (this.destroyed) return;
      const end = Math.min(offset + CHUNK_SIZE, this.allLines.length);
      for (let i = offset; i < end; i++) {
        this.allLines[i].globalIdx = i;
      }
      offset = end;
      if (offset < this.allLines.length) {
        setTimeout(processChunk, 0);
      } else {
        this._finalizeAfterTrim();
      }
    };
    setTimeout(processChunk, 0);
  }

  // Shared post-trim cleanup: rebuild filtered view, trigger render, defer context blocks.
  private _finalizeAfterTrim(): void {
    this.levelJumpIndices.clear();
    this.computeFilteredLines();
    const el = this.logBodyRef?.nativeElement;
    if (el) el.style.overflowAnchor = 'none';
    this._safeMarkForCheck();
    if (this.followTail && !this._userLeftBottom) {
      this.scrollToBottom();
      this.scheduleNextPoll();
    }
    setTimeout(() => {
      this._isProcessingTrim = false;
      if (!this.destroyed) this.computeContextBlocks();
      if (el) el.style.overflowAnchor = '';
      if (this.followTail && !this._userLeftBottom) {
        if (!this._atBottom) this.scrollToBottom();
        if (!this.pollTimer) this.scheduleNextPoll();
      }
    }, 0);
  }

  private prependLogEntries(entries: {key: string, line: string}[], onComplete?: () => void): void {
    const el = this.logBodyRef?.nativeElement;
    const oldScrollHeight = el ? el.scrollHeight : 0;
    const oldScrollTop    = el ? el.scrollTop    : 0;

    const CHUNK_SIZE = 500;
    let offset = 0;
    const newLines: ParsedLine[] = [];

    const processChunk = () => {
      if (this.destroyed) return;
      const end = Math.min(offset + CHUNK_SIZE, entries.length);
      for (let i = offset; i < end; i++) {
        const entry = entries[i];
        const cleaned = entry.line.replace(/\r?\n$/, '');
        if (!cleaned.trim()) continue;
        const parsed = parseLine(cleaned);
        if (!parsed.timestamp && newLines.length > 0) {
          const prev = newLines[newLines.length - 1];
          prev.text += '\n' + parsed.text;
          prev.raw  += '\n' + parsed.raw;
          // Append only the lowercased new part; re-lowercasing the whole entry is O(n²) for long stack traces.
          prev.rawLower += '\n' + parsed.rawLower;
          prev.html = undefined; // text changed: rebuild the cached highlight HTML
          prev.key = entry.key;
        } else {
          parsed.key = entry.key;
          parsed.globalIdx = newLines.length;
          if (parsed.raw.includes('StartUp')) {
            if (STARTUP_START_RE.test(parsed.raw))      parsed.isStartupBoundary = 'START';
            else if (STARTUP_STOP_RE.test(parsed.raw))  parsed.isStartupBoundary = 'STOP';
          }
          newLines.push(parsed);
        }
      }
      offset = end;

      if (offset < entries.length) {
        setTimeout(processChunk, 0);
        return;
      }

      // All entries parsed — merge and rebuild.
      if (newLines.length === 0) return;

      // Shift globalIdx of all existing lines to make room for the prepended block.
      const shift = newLines.length;
      for (const line of this.allLines) {
        line.globalIdx += shift;
      }
      // Keep activeLineIdx in sync with the shifted globalIdx values.
      if (this.activeLineIdx !== null) {
        this.activeLineIdx += shift;
      }
      this.allLines = [...newLines, ...this.allLines];

      // Full rebuild needed since globalIdx values changed across all lines.
      this.rebuildLevelStats();
      this.levelJumpIndices.clear();
      this.computeFilteredLines();
      this.computeContextBlocks();

      if (el) {
        setTimeout(() => {
          el.scrollTop = oldScrollTop + (el.scrollHeight - oldScrollHeight);
        }, 0);
      }
      // onComplete runs after merge: trimBuffer fires on the real allLines length,
      // and isLoadingPrev stays true until here so scroll events can't re-trigger fetchPrev.
      onComplete?.();
      this._safeMarkForCheck();
    };

    processChunk();
  }

  private rebuildLevelStats(): void {
    this.levelCounts = { error: 0, warn: 0, info: 0, debug: 0, trace: 0, other: 0 };
    this.hasInfo = this.hasWarn = this.hasError = this.hasDebug = this.hasTrace = false;
    this.updateLevelStats(0);
  }

  private _evictHighlightCache(from: number, to: number): void {
    for (let i = from; i < to; i++) {
      this.allLines[i].text = '';
      this.allLines[i].raw = '';
      this.allLines[i].rawLower = '';
      this.allLines[i].html = undefined;
      this.allLines[i].tsDisplay = undefined;
    }
  }

  private _subtractLevelStats(from: number, to: number): void {
    const c = { ...this.levelCounts };
    for (let i = from; i < to; i++) {
      switch (this.allLines[i].level) {
        case 'ERROR': c['error']--; break;
        case 'WARN':  c['warn']--;  break;
        case 'INFO':  c['info']--;  break;
        case 'DEBUG': c['debug']--; break;
        case 'TRACE': c['trace']--; break;
        default:      c['other']--; break;
      }
    }
    this.hasError = c['error'] > 0;
    this.hasWarn  = c['warn']  > 0;
    this.hasInfo  = c['info']  > 0;
    this.hasDebug = c['debug'] > 0;
    this.hasTrace = c['trace'] > 0;
    this.levelCounts = c;
  }

  private getApiUrl(): string {
    switch (this.request?.type) {
      case 'agent': return 'agent/log';
      case 'joc':   return 'joc/log';
      default:      return 'controller/log';
    }
  }

  private getRunningApiUrl(): string {
    switch (this.request?.type) {
      case 'agent': return 'agent/log/running';
      case 'joc':   return 'joc/log/running';
      default:      return 'controller/log/running';
    }
  }

  private getNextApiUrl(): string {
    switch (this.request?.type) {
      case 'agent': return 'agent/log/next';
      case 'joc':   return 'joc/log/next';
      default:      return 'controller/log/next';
    }
  }

  private getPrevApiUrl(): string {
    switch (this.request?.type) {
      case 'agent': return 'agent/log/prev';
      case 'joc':   return 'joc/log/prev';
      default:      return 'controller/log/prev';
    }
  }

  onLogBodyScroll(event: Event): void {
    const el = event.target as HTMLElement;
    const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 150;
    const atTop    = el.scrollTop <= 150;
    // Always update scroll state so pause/resume is never missed.
    this._atBottom = atBottom;
    const scrolledUp = el.scrollTop < this._lastScrollTop;
    this._lastScrollTop = el.scrollTop;
    const isUserScroll = this._isUserScroll;
    // "Really at the bottom" for follow-tail pause/resume (the 150 px above is for loading more lines).
    const atEnd = el.scrollTop + el.clientHeight >= el.scrollHeight - this.FOLLOW_BOTTOM_PX;
    // Pause only when the USER scrolled up away from the end (wheel, keys and touch already paused
    // in their input handlers; this covers dragging the scrollbar). Programmatic scrolling, Chrome
    // scroll anchoring and layout changes also fire scroll events but are not preceded by user
    // input, and appended lines never decrease scrollTop.
    const userScrolledUp = this.followTail && !this._userLeftBottom && scrolledUp && !atEnd
      && (this._isProcessingTrim ? this._pointerDownInBody : isUserScroll);
    if (userScrolledUp) {
      // Also during a trim re-index: _finalizeAfterTrim() then keeps the pause instead of
      // scrolling the user back to the end.
      this._userLeftBottom = true;
      this.clearPollTimer();
      this.activeLineIdx = null;
      clearTimeout(this._scrollToBottomTimer);
      this._scrollToBottomTimer = undefined;
    }
    // Block fetch operations (not scroll-state updates) during trim re-index.
    if (this._isProcessingTrim) return;
    if (this.followTail) {
      // Resume once the view is really back at the end (by the user or the "end" button), but not
      // in the middle of an upward gesture that has not yet moved the view away from the end.
      if (this._userLeftBottom && atEnd && !this._isScrollingUp) {
        this._userLeftBottom = false;
        this.activeLineIdx = null;
        this.scheduleNextPoll(0);
      }
      if (atTop && !atBottom && isUserScroll && !this.isLoadingPrev && !this.firstLogLineReached && this.allLines.length > 0) {
        this.cancelActivePollFetch();
        this.fetchPrev();
      }
    } else {
      if (atBottom && !this.isLoadingNext && !this.isLoadingPrev && !this.lastLogLineReached) {
        this.fetchNext();
      } else if (atTop && !this.isLoadingPrev && !this.isLoadingNext && !this.firstLogLineReached && this.allLines.length > 0) {
        this.fetchPrev();
      }
    }
  }

  private getDownloadApiUrl(): string {
    switch (this.request?.type) {
      case 'agent': return 'agent/log/download';
      case 'joc':   return 'joc/log/download';
      default:      return 'controller/log/download';
    }
  }

  private buildRequest(): any {
    const r = this.request;
    const req: any = {};
    if (r.type === 'controller') {
      if (r.controllerId) req.controllerId = r.controllerId;
      if (r.role)         req.role         = r.role;
    } else if (r.type === 'agent') {
      if (r.controllerId) req.controllerId = r.controllerId;
      if (r.agentId)      req.agentId      = r.agentId;
      if (r.subagentId)   req.subagentId   = r.subagentId;
    } else if (r.type === 'joc') {
      if (r.serviceId) req.serviceId = r.serviceId;
    }
    // Hierarchical level: DEBUG → server sends DEBUG + TRACE; WARN → WARN + ERROR
    req.level    = r.level    || 'INFO';
    req.dateFrom = r.dateFrom;
    if (r.dateTo)     req.dateTo     = r.dateTo;
    if (r.timeZone)   req.timeZone   = r.timeZone;
    if (r.numOfLines) req.numOfLines = r.numOfLines;
    req.limit      = this.numOfNextLogLines;
    return req;
  }
}

// ─── Filter/config modal ─────────────────────────────────────────────────────
@Component({
  standalone: false,
  selector: 'app-log-console-modal',
  templateUrl: './log-console-modal.component.html'
})
export class LogConsoleModalComponent implements OnInit {
  readonly modalData: any = inject(NZ_MODAL_DATA);

  type: 'controller' | 'agent' | 'joc' = 'controller';

  form: any = {
    controllerId:    '',
    role:            '',
    agentId:         '',
    subagentId:      '',
    serviceId:       'JOC',
    level:           'INFO',
    dateMode:        'relative' as 'relative' | 'specific',
    dateFrom:        '0d',
    dateFromDate:    null as Date | null,
    fromTime:        '',   // 'HH:mm:ss', typed or picked in app-date-input
    dateTo:          '',
    dateToDate:      null as Date | null,
    toTime:          '',   // 'HH:mm:ss', typed or picked in app-date-input
    timeZone:        '',
    numOfLines:      null,
    limit:           null
  };

  logRequest: LogConsoleRequest | null = null;
  isDownloading = false;
  preferencesTz = '';
  dateFormat = '';

  readonly levelOptions = [
    { value: 'WARN',  label: 'logConsole.label.levelOption.warn'  },
    { value: 'INFO',  label: 'logConsole.label.levelOption.info'  },
    { value: 'DEBUG', label: 'logConsole.label.levelOption.debug' },
  ];
  readonly roleOptions = ['PRIMARY', 'BACKUP'];

  readonly serviceIdOptions = [
    { name: 'logConsole.serviceId.label.joc',             value: 'JOC' },
    { name: 'logConsole.serviceId.label.cluster',         value: 'CLUSTER' },
    { name: 'logConsole.serviceId.label.history',         value: 'HISTORY' },
    { name: 'logConsole.serviceId.label.dailyPlan',       value: 'DAILYPLAN' },
    { name: 'logConsole.serviceId.label.cleanUp',         value: 'CLEANUP' },
    { name: 'logConsole.serviceId.label.monitor',         value: 'MONITOR' },
    { name: 'logConsole.serviceId.label.logNotification', value: 'LOGNOTIFICATION' },
    { name: 'logConsole.serviceId.label.reports',         value: 'REPORTS' },
    { name: 'logConsole.serviceId.label.authentication',  value: 'AUTHENTICATION' },
    { name: 'logConsole.serviceId.label.audit',           value: 'AUDIT' },
  ];

  constructor(public activeModal: NzModalRef, private coreService: CoreService, private translate: TranslateService) {}

  ngOnInit(): void {
    // Resolve user profile timezone and date format
    let prefs: any = {};
    if (sessionStorage['preferences']) {
      try {
        prefs = JSON.parse(sessionStorage['preferences']) || {};
        this.preferencesTz = prefs.zone || '';
        if (prefs.numOfNextLogLines) this.form.limit      = Number(prefs.numOfNextLogLines) || null;
      } catch { /**/ }
    }
    this.dateFormat = this.coreService.getDateFormat(prefs.dateFormat);
    if (!this.preferencesTz) {
      this.preferencesTz = this.coreService.getTimeZone();
    }

    // Apply context-specific fields from the modal caller
    const data = this.modalData || {};
    if (data.type)         this.type              = data.type;
    if (data.controllerId) this.form.controllerId = data.controllerId;
    if (data.agentId)      this.form.agentId      = data.agentId;
    if (data.subagentId)   this.form.subagentId   = data.subagentId;
    if (data.role)         this.form.role         = data.role;

    // Default timezone = user profile timezone
    this.form.timeZone = this.preferencesTz;

    // Restore last-used form parameters from session storage
    const saved = sessionStorage['logConsoleLastForm'];
    if (saved) {
      try {
        const s = JSON.parse(saved);
        if (s.level !== undefined)      this.form.level      = s.level;
        if (s.dateMode !== undefined)   this.form.dateMode   = s.dateMode;
        if (s.dateFrom !== undefined)   this.form.dateFrom   = s.dateFrom;
        if (s.dateTo !== undefined)     this.form.dateTo     = s.dateTo;
        if (s.timeZone)                 this.form.timeZone   = s.timeZone;
        if (s.dateFromDate) this.form.dateFromDate = new Date(s.dateFromDate);
        if (s.dateToDate)   this.form.dateToDate   = new Date(s.dateToDate);
        // Times are stored as 'HH:mm:ss'; older sessions stored an ISO date (dateFromTime/dateToTime).
        this.form.fromTime = this.restoreTime(s.fromTime, s.dateFromTime);
        this.form.toTime   = this.restoreTime(s.toTime, s.dateToTime);
        // Keep the clock icons of app-date-input in step with the restored text
        if (this.form.fromTime) this.coreService.selectTime(this.form.fromTime, true, this.form, 'from');
        if (this.form.toTime)   this.coreService.selectTime(this.form.toTime, true, this.form, 'toTime');
        if (s.numOfLines)     this.form.numOfLines = Number(s.numOfLines);
        if (s.serviceId)      this.form.serviceId  = s.serviceId;
      } catch { /**/ }
    }
  }

  get sourceName(): string {
    const suffix = this.translate.instant('log.label.logs');
    if (this.type === 'joc') return this.translate.instant('logConsole.label.joc') + ' ' + suffix;
    if (this.type === 'agent') return (this.form.agentId || this.translate.instant('logConsole.label.agent')) + ' ' + suffix;
    return (this.form.controllerId || this.translate.instant('logConsole.label.controller')) + ' ' + suffix;
  }

  get effectiveTz(): string {
    return this.form.timeZone || this.preferencesTz;
  }

  /** True when the user chose a timezone different from their profile timezone. */
  get isTimezoneModified(): boolean {
    return !!(this.form.timeZone && this.form.timeZone !== this.preferencesTz);
  }

  get isShowDisabled(): boolean {
    const dateFromOk = this.form.dateMode === 'relative'
      ? !!this.form.dateFrom?.trim()
      : !!this.form.dateFromDate;
    if (!dateFromOk) return true;
    if (this.type === 'controller' && !this.form.controllerId) return true;
    if (this.type === 'agent' && (!this.form.controllerId || !this.form.agentId)) return true;
    if (this.type === 'joc' && !this.form.serviceId) return true;
    return false;
  }

  get isDownloadDisabled(): boolean {
    return this.isShowDisabled || this.isDownloading;
  }

  showLogs(): void {
    this.saveFormState();
    const req = this.buildLogRequest();
    const params = new URLSearchParams();
    params.set('type', req.type);
    if (req.controllerId) params.set('controllerId', req.controllerId);
    if (req.role)         params.set('role',         req.role);
    if (req.agentId)      params.set('agentId',      req.agentId);
    if (req.subagentId)   params.set('subagentId',   req.subagentId);
    if (req.serviceId)    params.set('serviceId',    req.serviceId);
    if (req.level)        params.set('level',        req.level);
    if (req.dateFrom)     params.set('dateFrom',     req.dateFrom);
    if (req.dateTo)       params.set('dateTo',       req.dateTo);
    if (req.timeZone)     params.set('timeZone',     req.timeZone);
    if (req.numOfLines)   params.set('numOfLines',   String(req.numOfLines));
    if (req.limit)         params.set('limit',         String(req.limit));
    this.activeModal.close();
    const savedW = window.localStorage['syslog_window_wt'];
    const savedH = window.localStorage['syslog_window_ht'];
    const w = savedW ? Number(savedW) : (window.innerWidth  || 1400);
    const h = savedH ? Number(savedH) : (window.innerHeight || 800);
    const left = Math.max(0, (screen.width  - w) / 2);
    const top  = Math.max(0, (screen.height - h) / 2);
    window.open(
      '#/system-log?' + params.toString(),
      '_blank',
      `width=${w},height=${h},top=${top},left=${left},resizable=1,scrollbars=1,status=0,toolbar=0,menubar=0,location=0`
    );
  }

  download(): void {
    this.saveFormState();
    this.isDownloading = true;
    const req = this.buildLogRequest();
    const apiUrl  = this.getDownloadApiUrl(req.type);
    this.coreService.download(apiUrl, this.buildDownloadPayload(req), '', () => {
      this.isDownloading = false;
    });
  }

  onTypeChange(): void {}

  get forcedLevel(): string | null {
    if (this.form.serviceId === 'AUTHENTICATION') return 'DEBUG';
    if (this.form.serviceId === 'AUDIT') return 'INFO';
    return null;
  }

  onServiceIdChange(): void {
    const forced = this.forcedLevel;
    if (forced) {
      this.form.level = forced;
    }
  }

  /** Returns a valid 'HH:mm:ss' (missing minutes/seconds filled with 00) or '' when the value is empty or invalid. */
  private normalizeTime(value: string): string {
    const match = /^(\d{1,2})(?::(\d{1,2})?)?(?::(\d{1,2})?)?$/.exec((value || '').trim());
    if (!match) {
      return '';
    }
    const [h, m, s] = [match[1], match[2] || '0', match[3] || '0'].map(v => Number(v));
    if (h > 24 || m > 59 || s > 59) {
      return '';
    }
    if (h === 24) {
      return '23:59:59';
    }
    return [h, m, s].map(v => String(v).padStart(2, '0')).join(':');
  }

  /** Restores a saved time; falls back to the ISO date that older sessions stored. */
  private restoreTime(time: string, legacyIso: string): string {
    if (time) {
      return this.normalizeTime(time);
    }
    if (legacyIso) {
      const d = new Date(legacyIso);
      if (!isNaN(d.getTime())) {
        return [d.getHours(), d.getMinutes(), d.getSeconds()].map(v => String(v).padStart(2, '0')).join(':');
      }
    }
    return '';
  }

  private saveFormState(): void {
    const toSave: any = {
      level:      this.form.level,
      dateMode:   this.form.dateMode,
      dateFrom:   this.form.dateFrom,
      dateTo:     this.form.dateTo,
      limit:      this.form.limit,
      timeZone:   this.form.timeZone,
      serviceId:  this.form.serviceId || undefined
    };
    if (this.form.dateFromDate instanceof Date) toSave.dateFromDate = this.form.dateFromDate.toISOString();
    if (this.form.dateToDate   instanceof Date) toSave.dateToDate   = this.form.dateToDate.toISOString();
    if (this.form.fromTime) toSave.fromTime = this.form.fromTime;
    if (this.form.toTime)   toSave.toTime   = this.form.toTime;
    if (this.form.numOfLines) toSave.numOfLines = this.form.numOfLines;
    try { sessionStorage['logConsoleLastForm'] = JSON.stringify(toSave); } catch { /**/ }
  }

  private buildLogRequest(): LogConsoleRequest {
    const tz = this.effectiveTz;
    // Build a datetime string from picker values without browser-timezone influence,
    // then interpret it in the effective timezone and send UTC to the API.
    const buildDateStr = (dateVal: Date, timeVal: string, defaultTime: string): string => {
      const y  = dateVal.getFullYear();
      const mo = String(dateVal.getMonth() + 1).padStart(2, '0');
      const d  = String(dateVal.getDate()).padStart(2, '0');
      return `${y}-${mo}-${d} ${this.normalizeTime(timeVal) || defaultTime}`;
    };
    let dateFrom: string;
    if (this.form.dateMode === 'specific' && this.form.dateFromDate) {
      const localStr = buildDateStr(this.form.dateFromDate, this.form.fromTime, '00:00:00');
      // dateFrom = moment.tz(localStr, 'YYYY-MM-DD HH:mm:ss', tz).utc().format('YYYY-MM-DDTHH:mm:ss[Z]');
      dateFrom = localStr;
    } else {
      dateFrom = this.form.dateFrom?.trim() || '0d';
    }
    let dateTo: string | undefined;
    if (this.form.dateMode === 'specific' && this.form.dateToDate) {
      const localStr = buildDateStr(this.form.dateToDate, this.form.toTime, '23:59:59');
      // dateTo = moment.tz(localStr, 'YYYY-MM-DD HH:mm:ss', tz).utc().format('YYYY-MM-DDTHH:mm:ss[Z]');
      dateTo = localStr;
    } else {
      dateTo = this.form.dateTo?.trim() || undefined;
    }
    return {
      type:         this.type,
      controllerId: this.form.controllerId || undefined,
      role:         this.form.role         || undefined,
      agentId:      this.form.agentId      || undefined,
      subagentId:   this.form.subagentId   || undefined,
      serviceId:    this.form.serviceId    || undefined,
      level:        this.form.level        || 'INFO',
      dateFrom,
      dateTo,
      // Always send timeZone so the API interprets dateFrom/dateTo in the correct
      // timezone and so that displayTz is populated for timestamp rendering.
      timeZone:     this.effectiveTz || undefined,
      numOfLines:   this.form.numOfLines ? Number(this.form.numOfLines) : undefined,
      limit:        this.form.limit      ? Number(this.form.limit)      : undefined
    };
  }

  private buildDownloadPayload(req: LogConsoleRequest): any {
    const p: any = {};
    if (req.type === 'controller') {
      if (req.controllerId) p.controllerId = req.controllerId;
      if (req.role) p.role = req.role;
    } else if (req.type === 'agent') {
      if (req.controllerId) p.controllerId = req.controllerId;
      if (req.agentId)    p.agentId    = req.agentId;
      if (req.subagentId) p.subagentId = req.subagentId;
    } else if (req.type === 'joc') {
      if (req.serviceId) p.serviceId = req.serviceId;
    }
    p.level    = req.level    || 'INFO';
    p.dateFrom = req.dateFrom;
    if (req.dateTo)     p.dateTo     = req.dateTo;
    if (req.timeZone)   p.timeZone   = req.timeZone;
    if (req.numOfLines) p.numOfLines = req.numOfLines;
    return p;
  }

  private getDownloadApiUrl(type: 'controller' | 'agent' | 'joc'): string {
    switch (type) {
      case 'agent': return 'agent/log/download';
      case 'joc':   return 'joc/log/download';
      default:      return 'controller/log/download';
    }
  }
}
