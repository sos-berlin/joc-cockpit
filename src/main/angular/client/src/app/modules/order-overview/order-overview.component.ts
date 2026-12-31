import {
  
  ChangeDetectorRef,
  Component,
  Directive,
  EventEmitter, forwardRef,
  inject,
  Input,
  Output,
  SimpleChanges,
  ViewChild, ViewContainerRef
} from '@angular/core';
import {Subject, Subscription} from 'rxjs';
import {ActivatedRoute} from '@angular/router';
import {TranslateService} from '@ngx-translate/core';
import {NZ_MODAL_DATA, NzModalRef, NzModalService} from 'ng-zorro-antd/modal';
import {isArray, isEmpty} from 'underscore';
import {takeUntil} from 'rxjs/operators';
import {SaveService} from '../../services/save.service';
import {SearchPipe, OrderPipe} from '../../pipes/core.pipe';
import {ExcelService} from '../../services/excel.service';
import {CoreService} from '../../services/core.service';
import {DataService} from '../../services/data.service';
import {AuthService} from '../../components/guard';
import {CommentModalComponent} from '../../components/comment-modal/comment.component';
import {
  ChangeParameterModalComponent,
  ModifyStartTimeModalComponent
} from '../../components/modify-modal/modify.component';
import {ResumeOrderModalComponent} from '../../components/resume-modal/resume.component';
import {TreeComponent} from '../../components/tree-navigation/tree.component';
import {AbstractControl, NG_VALIDATORS, Validator} from "@angular/forms";
import {OrderActionComponent} from "./order-action/order-action.component";
import {ConfirmModalComponent} from "../../components/comfirm-modal/confirm.component";
import {CreateTagModalComponent} from "../configuration/inventory/inventory.component";
import { ValueEditorComponent } from 'src/app/components/value-editor/value.component';
import {PriorityModalComponent} from "../../components/priority-modal/priority-modal.component";

declare const $;

@Directive({
  standalone: false,
  selector: '[appValidateRelativeDate]',
  providers: [
    {provide: NG_VALIDATORS, useExisting: forwardRef(() => RelativeDateValidator), multi: true}
  ]
})
export class RelativeDateValidator implements Validator {
  @Input('appValidateRelativeDate') appValidateRelativeDate: string;

  constructor(private coreService: CoreService) {
  }

  validate(c: AbstractControl): { [key: string]: any } {
    let v = c.value;
    if (v != null) {
      if (v == '') {
        return null;
      }
      let momentObj = this.coreService.getDate(v, this.appValidateRelativeDate);
      if (/^([+-]?0|([+-]?[0-9]+[smhdwMy])+|\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}([,.]\\d{1,3})?)(Z|[+-]\\d{2}(:?\\d{2})?)?$/.test(v)
        || (momentObj._isValid && momentObj._pf.unusedInput.length == 0 && momentObj._pf.unusedTokens < 2)
      ) {
        return null;
      }
    } else {
      return null;
    }
    return {
      invalidDuration: true
    };
  }
}


@Component({
  standalone: false,
  selector: 'app-pie-chart',
  templateUrl: './chart-template.component.html',
})
export class OrderPieChartComponent {
  @Input() schedulerId: any;
  @Input() state: any;
  @Input() date: any;
  @Input() timeZone: any;
  @Output() setState: EventEmitter<any> = new EventEmitter();
  ordersData: any = [];
  loading = true;
  snapshot: any = {};
  view: any[] = [240, 240];
  // options
  gradient = true;
  isDoughnut = false;
  colorScheme = {
    domain: []
  };
  setObj = new Map();

  subscription: Subscription;

  constructor(public coreService: CoreService, private dataService: DataService, private translate: TranslateService) {
    this.subscription = dataService.eventAnnounced$.subscribe(res => {
      this.refresh(res);
    });
  }

  ngOnInit(): void {
    this.init();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!this.loading) {
      if (changes['schedulerId'] || changes['date'] || changes['state']) {
        this.init();
      }
    }
  }

  ngOnDestroy(): void {
    this.subscription.unsubscribe();
  }

  refresh(args: { eventSnapshots: any[] }): void {
    if (args.eventSnapshots && args.eventSnapshots.length > 0) {
      for (let j = 0; j < args.eventSnapshots.length; j++) {
        if (args.eventSnapshots[j].eventType === 'WorkflowStateChanged') {
          this.init();
          break;
        }
      }
    }
  }

  setFilter(state): void {
    this.state = state;
    this.setState.emit(this.state);
  }

  onSelect(data): void {
    this.setFilter(this.setObj.get(data.name).toUpperCase());
  }

  private init(): void {
    const obj: any = {controllerId: this.schedulerId};
    if (this.date !== 'ALL') {
      obj.dateTo = this.date;
      if (this.date === '2d') {
        obj.dateFrom = '1d';
      }
      obj.timeZone = this.timeZone;
    }
    this.coreService.post('orders/overview/snapshot', obj).subscribe({
      next: (res: any) => {
        this.snapshot = res.orders;
        this.loading = false;
        this.preparePieData(this.snapshot);
      }, error: () => this.loading = false
    });
  }

  private preparePieData(res): void {
    const ordersData = [];
    this.colorScheme.domain = [];
    this.setObj = new Map();
    for (let prop in res) {
      if (res[prop] > 0) {
        let obj: any = {};
        obj.name = prop;
        try {
          const txt = prop === 'terminated' ? 'completed' : prop;
          this.translate.get(txt.toUpperCase()).subscribe(translatedValue => {
            obj.name = translatedValue;
          });
        } catch (e) {
        }
        this.setObj.set(obj.name, prop);
        obj.value = res[prop];
        ordersData.push(obj);
        if (prop === 'pending') {
          this.colorScheme.domain.push('#fdee00');
        } else if (prop === 'scheduled') {
          this.colorScheme.domain.push('#efcc00');
        } else if (prop === 'prompting') {
          this.colorScheme.domain.push('#90EE90');
        } else if (prop === 'inProgress') {
          this.colorScheme.domain.push('#a3c6ea');
        } else if (prop === 'running') {
          this.colorScheme.domain.push('#7ab97a');
        } else if (prop === 'suspended') {
          this.colorScheme.domain.push('#FF8d1a');
        } else if (prop === 'waiting') {
          this.colorScheme.domain.push('#cccc00');
        } else if (prop === 'blocked') {
          this.colorScheme.domain.push('#b966b9');
        } else if (prop === 'failed') {
          this.colorScheme.domain.push('#ed365b');
        } else if (prop === 'terminated') {
          this.colorScheme.domain.push('#1591d4');
        }
      }
    }
    this.ordersData = ordersData;
  }
}

@Component({
  standalone: false,
  selector: 'app-all-order-resume',
  templateUrl: './all-order-resume-dialog.html',
  
})
export class AllOrderResumeModelComponent {
  readonly modalData: any = inject(NZ_MODAL_DATA);

  preferences: any;
  submitted = false;
  required = false;
  display: any;
  comments: any = {};
  controllerId: string;
  orders: any;
  orderIds: any = [];
  isFromWorkflow: boolean = false;
  resumeOrderFrom: string = 'samePosition';
  workflow: any;
  workflowId: any = null;
  resumeObj: any = {
    auditLog: {}
  };
  newPositions: any;
  positions: any;
  variables: any = [];
  constants = [];
  allowVariable = true;
  withCyclePosition = false;

  object = {
    setOfCheckedValue: new Set(),
    checked: false,
    indeterminate: false,
    startPosition: ''
  }

  constructor(private coreService: CoreService, public activeModal: NzModalRef, private modal: NzModalService, private cdr: ChangeDetectorRef){}

  ngOnInit(): void {
    this.preferences = this.modalData.preferences;
    this.display = this.preferences.auditLog;
    this.controllerId = this.modalData.controllerId;
    this.isFromWorkflow = this.modalData.isFromWorkflow;
    this.comments.radio = 'predefined';
    if (sessionStorage['$SOS$FORCELOGING'] === 'true') {
      this.required = true;
      this.display = true;
    }
    this.orders = this.modalData.orders;
      let firstWorkflowPath = null; // Store the first workflowId path
      let isMultipleWorkFlow = false;
      let index = 0;
      if (this.orders && this.orders.size > 0) {
        this.orders.forEach((order) => {
          if (index === 0) {
            firstWorkflowPath = order.workflowId.path;
            this.workflowId = order.workflowId;
          } else {
            if (firstWorkflowPath !== order.workflowId.path) {
              isMultipleWorkFlow = true; // Set to true if any mismatch is found
            }
          }
          this.orderIds.push(order.orderId);
          index++;
        });
      }
      if(isMultipleWorkFlow){
        this.workflowId = null;
      }
      if(this.workflowId) {
        this.getWorkflow();
      }
    this.resumeObj.controllerId = this.controllerId;
    this.resumeObj.orderIds = this.orderIds;
    if(this.orderIds.length > 0) {
      this.getPositions();
    }
  }

  private getWorkflow(): void {
    this.coreService.post('workflow', {
      controllerId: this.controllerId,
      workflowId: this.workflowId
    }).subscribe((res: any) => {
      this.workflow = {};
      this.workflow.jobs = res.workflow.jobs;
      this.workflow.configuration = {instructions: res.workflow.instructions};
      this.cdr.markForCheck();
    });
  }

  private getPositions(): void {

    this.coreService.post('orders/resume/positions', {
      controllerId: this.controllerId,
      orderIds: [...this.orders.keys()]
    }).subscribe({
      next: (res: any) => {
        if (res) {
          this.withCyclePosition = res.withCyclePosition;
          if (res.variablesNotSettable) {
            this.allowVariable = false;
          } else {
            this.variables = this.coreService.convertObjectToArray(res, 'variables');
            this.variables.forEach((val) => {
              if (val.value && isArray(val.value)) {
                val.isArray = true;
                val.value = val.value.map(item => {
                  return {value: item}
                })
              }
            });
          }
          this.constants = this.coreService.convertObjectToArray(res, 'constants');
          this.constants.forEach((item) => {
            if(item.value) {
              if (!(typeof item.value === 'object')) {
                this.coreService.removeSlashToString(item, 'value');
                if(typeof item.value == 'string') {
                  const startChar = item.value.substring(0, 1);
                  const endChar = item.value.substring(item.value.length - 1);
                  if ((startChar === '"' && endChar === '"') || (startChar === "'" && endChar === "'")) {
                    item.value = item.value.substring(1, item.value.length - 1);
                  }
                }
              } else {
                if(!Array.isArray(item.value)) {
                  let v: any = [];
                  Object.entries(item.value).map(([k1, v1]) => {
                    v.push({k1: v1})
                  });
                  item.type = 'map';
                  item.value = v;
                  item.value.forEach((val, index) => {
                    item.value[index] = Object.entries(item.value[index]).map(([k1, v1]) => {
                      return {name: k1, value: v1};
                    });
                  });
                  item.value.forEach((val) => {
                    this.coreService.removeSlashToString(val, 'value');
                  });
                } else {
                  item.type = 'list';
                  item.value.forEach((val, index) => {
                    item.value[index] = Object.entries(item.value[index]).map(([k1, v1]) => {
                      return {name: k1, value: v1};
                    });
                  });
                  item.value.forEach((val) => {
                    this.coreService.removeSlashToString(val, 'value');
                  });
                }
              }
            }
          });
          this.positions = new Map();
          res.positions.forEach((item) => {
            this.positions.set(item.positionString, item.position);
          });
        }
        this.cdr.markForCheck();
      }, error: () => { this.positions = []; this.cdr.markForCheck(); }
    });
  }

  onTimeChange(e: any): void {
    if (e === 'currentBlock') {
      this.resumeObj.fromCurrentBlock = true;
      delete this.resumeObj.position;
    } else if (e === 'label') {
      delete this.resumeObj.fromCurrentBlock;
      this.getPositions();
    } else {
      delete this.resumeObj.position;
      delete this.resumeObj.fromCurrentBlock;

    }
  }

  onAllChecked(isChecked: boolean): void {
    if (!isChecked) {
      this.object.indeterminate = false;
      this.object.setOfCheckedValue.clear();
    } else {
      this.variables.forEach(item => this.updateCheckedSet(item, isChecked));
    }
  }

  onItemChecked(item: any, checked: boolean): void {
    this.updateCheckedSet(item, checked);
  }

  updateCheckedSet(data: any, checked: boolean): void {
    if (data.name && (data.value || data.value == 0 || data.value == false)) {
      if (checked) {
        this.object.setOfCheckedValue.add(data.name);
      } else {
        this.object.setOfCheckedValue.delete(data.name);
      }
    }
    this.object.checked = this.variables.every(item => {
      return this.object.setOfCheckedValue.has(item.name);
    });
    this.object.indeterminate = this.object.setOfCheckedValue.size > 0 && !this.object.checked;
  }

  addArgument(): void {
    const param: any = {
      name: '',
      value: ''
    };
    if (this.variables) {
      if (!this.coreService.isLastEntryEmpty(this.variables, 'name', '')) {
        this.variables.push(param);
      }
    }
  }

  removeArgument(index): void {
    this.variables.splice(index, 1);
  }

  addArgumentVal(list): void {
    list.push({value: ''});
  }

  removeArgumentVal(list, index): void {
    list.splice(index, 1);
  }

  onKeyPress($event, argument): void {
    if (argument.name && argument.value) {
      this.onItemChecked(argument, true);
    }
    if ($event.which === '13' || $event.which === 13) {
      $event.preventDefault();
      this.addArgument();
    }
  }

  openEditor(data): void {
      const modal = this.modal.create({
        nzTitle: undefined,
        nzContent: ValueEditorComponent,
        nzClassName: 'lg',
        nzData: {
          data: data.value
        },
        nzFooter: null,
        nzAutofocus: null,
        nzClosable: false,
        nzMaskClosable: false
      });
      modal.afterClose.subscribe(result => {
        if (result) {
          data.value = result;
        }
        this.cdr.markForCheck();
      });
    }

  helpPage(): void{
    this.coreService.openHelpPage('workflows-orders-resume');
  }

  // getPositions(){
  //   const obj = {
  //     controllerId: this.controllerId,
  //     orderIds: this.orderIds
  //   }
  //   this.coreService.post('orders/resume/positions', obj).subscribe({
  //     next: (res) => {
  //     this.positions = res.positions;
  //     }, error: () => {
  //     }
  //   });
  // }

  onSubmit(){
    // this.submitted = true;
    // this.coreService.getAuditLogObj(this.comments, this.resumeObj.auditLog);
    // this.coreService.post('orders/resume', this.resumeObj).subscribe({
    //   next: () => {
    //     this.activeModal.close('DONE');
    //   }, error: () => {
    //     this.submitted = false;
    //   }
    // });

    this.submitted = true;
    const obj: any = {
      controllerId: this.controllerId, orderIds: []
    };
    if (this.orders) {
      obj.orderIds = [...this.orders.keys()];
    }
    if (this.allowVariable && this.variables.length > 0) {
      let argu = this.variables.filter((item) => {
        return item.name && this.object.setOfCheckedValue.has(item.name);
      });
      if (argu.length > 0) {
        obj.variables = this.coreService.keyValuePair(argu);
        for (let i in obj.variables) {
          if (isArray(obj.variables[i])) {
            obj.variables[i] = obj.variables[i].map(val => val.value)
          }
        }
      }
    }
    obj.force = this.resumeObj.force;
    if (this.resumeOrderFrom === 'currentBlock') {
      obj.fromCurrentBlock = true;
      delete obj.position;
    }
    if (this.resumeObj.position) {
      obj.position = this.resumeObj.position;
      delete obj.fromCurrentBlock;
    }

    if (this.object.startPosition) {
      obj.position = this.positions.get(this.object.startPosition);
      delete obj.fromCurrentBlock;
    }
    obj.auditLog = {};
    this.coreService.getAuditLogObj(this.comments, obj.auditLog);
    this.coreService.post('orders/resume', obj).subscribe({
      next: () => {
        this.activeModal.close('Done');
      }, error: () => { this.submitted = false; this.cdr.markForCheck(); }
    });
  }
}

@Component({
  standalone: false,
  selector: 'app-order-overview',
  templateUrl: './order-overview.component.html',
  styleUrls: ['./order-overview.component.css'],
  
})
export class OrderOverviewComponent {
  loading: boolean;
  isLoaded: boolean;
  schedulerIds: any = {};
  preferences: any = {};
  permission: any = {};
  orderFilters: any = {};
  resizerHeight: any = 200;
  sideView: any = {};
  selectedIndex = 0;
  showPanelObj: any;
  pageView: any;
  tree = [];
  listOfAgents: any = [];
  orders = [];
  history = [];
  auditLogs = [];
  data = [];
  orderOverview: any = {};
  orderOverviewAction: any = {};
  reloadState = 'no';
  isProcessing = false;
  isDropdownOpen = false;
  orderTags: string[] = [];
  tags: string[] = [];
  searchTag = { text: '', loading: false, tags: [], token: '' };
  searchOrderTag = { text: '', loading: false, tags: [], token: '' }
  searchableProperties = ['orderId', 'workflowId', 'path', 'state', '_text','priority', 'scheduledFor', 'position', 'tags', 'filteredTags'];
  workflowTagsPerWorkflow: any
  object = {
    mapOfCheckedId: new Map(),
    checked: false,
    indeterminate: false,
    isModify: false,
    isModifyStartTime: false,
    isTerminate: false,
    isCancel: false,
    isCancelWithKill: false,
    isSuspend: false,
    isSuspendWithKill: false,
    isResume: false,
    isContinue: false,
    isPrompt: false,
    isSuspendSoftly: false,
    isSuspendReset: false,
    isSuspendWithResetAndKill: false,
    isPriority: false,
    isAllFailed: false
  };

  filterBtn: any = [
    {status: 'ALL', text: 'all'},
    {status: 'PENDING', text: 'pending'},
    {status: 'SCHEDULED', text: 'scheduled'},
    {status: 'INPROGRESS', text: 'incomplete'},
    {status: 'RUNNING', text: 'running'},
    {status: 'SUSPENDED', text: 'suspended'},
    {status: 'PROMPTING', text: 'prompting'},
    {status: 'WAITING', text: 'waiting'},
    {status: 'BLOCKED', text: 'blocked'},
    {status: 'FAILED', text: 'failed'},
    {status: 'COMPLETED', text: 'completed'}
  ];

  agentFilterStates = ['PENDING', 'SCHEDULED', 'INPROGRESS', 'RUNNING', 'WAITING', 'BLOCKED'];

  dateFilterBtn: any = [
    {date: 'ALL', text: 'all'},
    {date: '1d', text: 'today'},
    {date: '1h', text: 'next1'},
    {date: '12h', text: 'next12'},
    {date: '24h', text: 'next24'},
    {date: '2d', text: 'nextDay'},
    {date: '7d', text: 'nextWeak'}
  ];
  orderTreeStatus = [
    {label: 'order.button.cancel', value: 'Cancel'},
    {label: 'order.button.cancelAndKillTask', value: 'cancelWithKill'},
    {label: 'order.button.suspend', value: 'Suspend'},
    {label: 'order.button.suspendAndKillTask', value: 'SuspendKillTask'},
    {label: 'order.button.continue', value: 'continue'}
  ]
  orderTreeStatusSuspended = [
    {label: 'order.button.cancel', value: 'Cancel'},
    {label: 'order.button.cancelAndKillTask', value: 'cancelWithKill'},
    {label: 'order.button.resume', value: 'Resume'},
    {label: 'order.button.continue', value: 'continue'}
  ]
  orderTreeStatusPrompting = [
    {label: 'order.button.cancel', value: 'Cancel'},
    {label: 'order.button.cancelAndKillTask', value: 'cancelWithKill'},
    {label: 'order.button.confirm', value: 'confirm'},
    {label: 'order.button.continue', value: 'continue'}
  ];
  orderTreeStatusFailed = [
    {label: 'order.button.cancel', value: 'Cancel'},
    {label: 'order.button.cancelAndKillTask', value: 'cancelWithKill'},
    {label: 'order.button.resume', value: 'resume'},
    {label: 'order.button.continue', value: 'continue'}
  ];
  orderTreeStatusCompleted = [
    {label: 'order.button.leaveWorkflow', value: 'Terminate'}
  ];
  priorities = [
    {label: 'inventory.label.high', value: 20000},
    {label: 'inventory.label.aboveNormal', value: 10000},
    {label: 'inventory.label.normal', value: 0},
    {label: 'inventory.label.belowNormal', value: -10000},
    {label: 'inventory.label.Low', value: -20000},
  ];
  subscription1: Subscription;
  subscription2: Subscription;
  /** The running ./orders request: a new request cancels it so that only the latest response is displayed (JOC-2273). */
  private ordersRequest: Subscription;
  private pendingHTTPRequests$ = new Subject<void>();

  @ViewChild(TreeComponent, {static: false}) child;
  @ViewChild(OrderActionComponent, {static: false}) actionChild;

  constructor(private authService: AuthService, public coreService: CoreService, private saveService: SaveService,
              private route: ActivatedRoute, private dataService: DataService, private searchPipe: SearchPipe,
              private translate: TranslateService, private excelService: ExcelService,
              public modal: NzModalService, private orderPipe: OrderPipe, public viewContainerRef: ViewContainerRef, private cdr: ChangeDetectorRef) {
    this.subscription1 = dataService.eventAnnounced$.subscribe(res => {
      this.refresh(res);
    });
    this.subscription2 = dataService.refreshAnnounced$.subscribe(() => {
      this.init();
    });

  }

  get selectedStateText(): string {
    const state = this.orderFilters?.filter?.state;
    if (state) {
      const found = this.filterBtn.find((b: any) => b.status === state);
      return found ? found.text : '';
    }
    return '';
  }

  ngOnInit(): void {
    this.init();
    this.fetchTags();
    this.fetchOrderTags();
  }

  ngOnDestroy(): void {
    if (this.child) {
      this.orderFilters.expandedKeys = this.child.defaultExpandedKeys;
      this.orderFilters.selectedkeys = this.child.defaultSelectedKeys;
    }
    this.coreService.setSideView(this.sideView);
    this.subscription1.unsubscribe();
    this.subscription2.unsubscribe();
    this.pendingHTTPRequests$.next();
    this.pendingHTTPRequests$.complete();
  }

  changedHandler(flag: boolean): void {
    this.isProcessing = flag;
  }

  dropdownChangedHandler(isOpen: boolean): void {
    this.isDropdownOpen = isOpen;
  }

  private init(): void {
    this.orderFilters = this.coreService.getOrderOverviewTab();
    this.orderFilters.filter.state = this.route.snapshot.paramMap.get('state');
    if (this.authService.permission) {
      this.permission = JSON.parse(this.authService.permission) || {};
    }
    if(!this.orderFilters.tagType){
      this.orderFilters.tagType = 'workflowTags';
    }
    if (sessionStorage['preferences']) {
      this.preferences = JSON.parse(sessionStorage['preferences']) || {};
    }

    this.schedulerIds = JSON.parse(this.authService.scheduleIds) || {};
    if (this.schedulerIds.selected) {
      const agentObj = {
        agentList: []
      };
      this.coreService.getAgents(agentObj, this.schedulerIds.selected, () => {
        this.listOfAgents = agentObj.agentList;
        this.cdr.markForCheck();
      });
    }
    this.sideView = this.coreService.getSideView();
    if (this.sideView.orderOverview && !this.sideView.orderOverview.show) {
      this.hidePanel();
    }
    if (localStorage['views']) {
      this.pageView = JSON.parse(localStorage['views']).order || this.preferences.orderOverviewPageView;
    } else {
      this.pageView = this.preferences.orderOverviewPageView;
    }
    if (this.pageView !== 'bulk') {
      this.getOrders({
        controllerId: this.schedulerIds.selected,
        states: this.getState()
      });
    } else {
      this.initTree();
    }
    if (this.orderFilters.tagType === 'workflowTags') {
      this.calTop();
      this.switchToTagging('workflowTags');

      setTimeout(() => {
        this.calTop();
      }, 100);
    } else if (this.orderFilters.tagType === 'orderTags') {
      this.calTop();
      this.switchToTagging('orderTags');

      setTimeout(() => {
        this.calTop();
      }, 100);
    }
  }

  private calTop(): void {
    const dom = $('.scroll-y');
    if (dom && dom.position()) {
      let top = dom.position().top + 12;
      top = top - $(window).scrollTop();
      if (top < 70) {
        top = 92;
      }
      if (top < 150 && top > 140) {
        top = 150;
      }

      $('.sticky').css('top', top);
    }
  }
  private initTree(): void {
    this.loading = false;
    if (this.schedulerIds.selected) {
      this.coreService.post('tree', {
        controllerId: this.schedulerIds.selected,
        forInventory: true,
        types: ['WORKFLOW']
      }).subscribe({
        next: res => {
          this.tree = this.coreService.prepareTree(res, true);
          this.loading = true;
          if (this.tree.length) {
            this.loadOrder();
          }
          this.cdr.markForCheck();
        }, error: () => { this.loading = true; this.cdr.markForCheck(); }
      });
    } else {
      this.loading = true;
    }
  }

  receiveAction($event): void {
    this.loading = true;
    const obj: any = {
      folders: [{folder: $event.path, recursive: $event.action !== 'NODE'}],
      controllerId: this.schedulerIds.selected
    };
    this.getOrderState(obj);
  }

  loadOrder(): void {
    this.reloadState = 'no';
    const obj: any = {
      folders: [],
      controllerId: this.schedulerIds.selected
    };
    let paths = [];
    if (this.child) {
      if (this.child.defaultSelectedKeys.length === 0) {
        this.child.defaultSelectedKeys = ['/'];
      }
      paths = this.child.defaultSelectedKeys;
    } else {
      paths = this.orderFilters.selectedkeys;
    }
    for (let x in paths) {
      obj.folders.push({folder: paths[x], recursive: false});
    }
    this.getOrderState(obj);
  }

  getOrderState(obj): void {
    if (this.orderFilters.filter.date !== 'ALL') {
      obj.dateTo = this.orderFilters.filter.date;
      if (this.orderFilters.filter.date === '2d') {
        obj.dateFrom = '1d';
      }
      obj.timeZone = this.preferences.zone;
    }
    this.coreService.post('orders/overview/snapshot', obj).subscribe({
      next: (res: any) => {
        this.orderOverview = res.orders;
        this.loading = true;
        this.isLoaded = true;
        this.cdr.markForCheck();
      }, error: () => {
        this.orderOverview = {};
        this.loading = true;
        this.isLoaded = true;
        this.cdr.markForCheck();
      }
    });
  }

  getObstacles(order): void {
    if ((order.state._text === 'INPROGRESS' || (order.state._text === 'WAITING' && order.state._reason === 'WAITING_FOR_ADMISSION')) && !order.obstacles) {
      order.obstacles = [];
      this.coreService.post('order/obstacles', {
        controllerId: this.schedulerIds.selected,
        orderId: order.orderId
      }).subscribe((res: any) => {
        order.obstacles = res.obstacles;
        this.cdr.markForCheck();
      });
    }
  }

  private getState(): string {
    let state;
    if (this.orderFilters.filter.state !== 'ALL') {
      if (this.orderFilters.filter.state === 'COMPLETED') {
        state = ['FINISHED', 'CANCELLED'];
      } else {
        state = [this.orderFilters.filter.state];
      }
    }

    return state;
  }

  private refresh(args: { eventSnapshots: any[] }): void {
    if (args.eventSnapshots && args.eventSnapshots.length > 0) {
      let flag = false;
      let flag1 = false;
      let flag2 = false;
      for (let j = 0; j < args.eventSnapshots.length; j++) {
        if ((args.eventSnapshots[j].eventType === 'ProblemEvent' || args.eventSnapshots[j].eventType === 'ProblemAsHintEvent') && args.eventSnapshots[j].message) {
          this.resetAction();
        }
        if (args.eventSnapshots[j].eventType === 'WorkflowStateChanged') {
          flag = true;
          if (!this.showPanelObj) {
            break;
          }
        }
        if (this.showPanelObj) {
          if ((args.eventSnapshots[j].eventType && (args.eventSnapshots[j].eventType.match('HistoryOrder') || args.eventSnapshots[j].eventType.match('HistoryChildOrder'))) && this.selectedIndex === 0) {
            if (args.eventSnapshots[j].workflow && args.eventSnapshots[j].workflow.path === this.showPanelObj.workflowId.path) {
              flag1 = true;
            }
          } else if (args.eventSnapshots[j].eventType === 'AuditLogChanged' && this.selectedIndex === 2) {
            flag2 = true;
          }
        }
      }
      if (flag && this.isLoaded) {
        this.isLoaded = false;
        if (this.pageView === 'bulk') {
          this.loadOrder();
        } else {
          this.refreshView();
        }
      }
      if (flag1) {
        this.loadOrderHistory();
      } else if (flag2) {
        this.loadAuditLogs();
      }
    }
  }

  private refreshView(): void {
    if (!this.isDropdownOpen && this.object.mapOfCheckedId.size === 0) {
      this.getOrders({
        controllerId: this.schedulerIds.selected,
        states: this.getState()
      });
    } else {
      setTimeout(() => {
        this.refreshView();
      }, 750);
    }
  }

  private getOrders(obj): void {
    this.reloadState = 'no';
    const tempOrder = this.orders.filter((order) => {
      return order.show;
    });
    let workflowTags  = Array.from(this.coreService.checkedTags) || [];
    let orderTags = Array.from(this.coreService.checkedOrderTags) || [];
    if (workflowTags.length > 0 || orderTags.length > 0) {
      if (workflowTags.length > 0 && this.orderFilters.tagType === 'workflowTags') {
        obj.workflowTags = workflowTags;
      } else if (orderTags.length > 0 && this.orderFilters.tagType === 'orderTags') {
        obj.orderTags = orderTags;
      }
    }
    if (this.isAgentFilterVisible() && this.orderFilters.filter.agentNames && this.orderFilters.filter.agentNames.length > 0) {
      obj.agentNames = this.orderFilters.filter.agentNames;
    }
    if (this.orderFilters.filter.date !== 'ALL') {
      obj.dateTo = this.orderFilters.filter.date;
      if (this.orderFilters.filter.date === '2d') {
        obj.dateFrom = '1d';
      }
      obj.timeZone = this.preferences.zone;
    }
    obj.limit = this.preferences.maxOrderRecords;
    obj.compact = true;
    if (this.orderFilters.filter.state === 'INPROGRESS' || this.orderFilters.filter.state === 'FAILED'
      || this.orderFilters.filter.state === 'RUNNING' || this.orderFilters.filter.state === 'COMPLETED') {
      if (this.orderFilters.isRelative) {
        if (this.orderFilters.filter.stateDateFrom) {
          if (/^([+-]?0|([+-]?[0-9]+[smhdwMy])+|\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}([,.]\\d{1,3})?)(Z|[+-]\\d{2}(:?\\d{2})?)?$/.test(this.orderFilters.filter.stateDateFrom)) {
            obj.stateDateFrom = this.orderFilters.filter.stateDateFrom;
          } else {
            obj.stateDateFrom = this.coreService.getDate(this.orderFilters.filter.stateDateFrom, this.preferences.dateFormat)._d;
          }
        }
        if (this.orderFilters.filter.stateDateTo) {
          if (/^([+-]?0|([+-]?[0-9]+[smhdwMy])+|\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}([,.]\\d{1,3})?)(Z|[+-]\\d{2}(:?\\d{2})?)?$/.test(this.orderFilters.filter.stateDateTo)) {
            obj.stateDateTo = this.orderFilters.filter.stateDateTo;
          } else {
            obj.stateDateTo = this.coreService.getDate(this.orderFilters.filter.stateDateTo, this.preferences.dateFormat)._d;
          }
        }
      } else {
        if (this.orderFilters.filter.stateDateFrom1) {
          obj.stateDateFrom = this.coreService.getDate(this.orderFilters.filter.stateDateFrom1, this.preferences.dateFormat)._d;
        }
        if (this.orderFilters.filter.stateDateTo1) {
          obj.stateDateTo = this.coreService.getDate(this.orderFilters.filter.stateDateTo1, this.preferences.dateFormat)._d;
        }
      }
    }
    if (!obj.stateDateFrom) {
      delete obj['stateDateFrom'];
    }
    if (!obj.stateDateTo) {
      delete obj['stateDateTo'];
    }
    if (obj.states?.includes("TERMINATED")) {
      obj.states = ["FINISHED"];
    }
    // Race condition: an older request (e.g. an event refresh without the new filter) must not overwrite the result of a newer one.
    this.ordersRequest?.unsubscribe();
    this.ordersRequest = this.coreService.post('orders', obj).pipe(takeUntil(this.pendingHTTPRequests$)).subscribe({
      next: (res: any) => {
        res.orders = this.orderPipe.transform(res.orders, this.orderFilters.filter.sortBy, this.orderFilters.reverse);
        this.workflowTagsPerWorkflow = res?.workflowTagsPerWorkflow
        this.orders = res.orders;
        if (this.orders.length === 0) {
          this.orderFilters.currentPage = 1;
        }
        if (tempOrder.length > 0) {
          for (let i = 0; i < this.orders.length; i++) {
            for (let j = 0; j < tempOrder.length; j++) {
              if (this.orders[i].orderId === tempOrder[j].orderId) {
                this.orders[i].show = true;
                if (this.orders[i].arguments && !this.orders[i].arguments[0]) {
                  this.orders[i].arguments = Object.entries(this.orders[i].arguments).map(([k, v]) => {
                    if (v && isArray(v)) {
                      v.forEach((list, index) => {
                        v[index] = Object.entries(list).map(([k1, v1]) => {
                          return {name: k1, value: v1};
                        });
                      });
                    }
                    return {name: k, value: v};
                  });
                }
                tempOrder.slice(j, 1);
                break;
              }
            }
            if (tempOrder.length === 0) {
              break;
            }
          }
        }
        if (this.showPanelObj && this.showPanelObj.orderId) {
          let flag = true;
          if (this.orders.length > 0) {
            for (let i = 0; i < this.orders.length; i++) {
              if (this.orders[i].orderId === this.showPanelObj.orderId) {
                flag = false;
                break;
              }
            }
          }
          if (flag) {
            this.hideAuditPanel();
          }
        }
        this.searchInResult();
        if (this.object.mapOfCheckedId.size > 0) {
          const tempObject = new Map();
          this.data.forEach((order) => {
            if (this.object.mapOfCheckedId.has(order.orderId)) {
              tempObject.set(order.orderId, order);
            }
          });
          this.object.mapOfCheckedId = tempObject;
          this.object.mapOfCheckedId.size > 0 ? this.refreshCheckedStatus() : this.resetCheckBox();
        } else {
          this.resetCheckBox();
        }
        this.updatePanelHeight();
        this.isLoaded = true;
        this.loading = true;
        this.resetAction();
        this.cdr.markForCheck();
      }, error: () => {
        this.resetCheckBox();
        this.isLoaded = true;
        this.loading = true;
        this.resetAction();
        this.cdr.markForCheck();
      }
    });
  }

  private _updatePanelHeight(): void {
    setTimeout(() => {
      let ht = (parseInt($('#orderTableId table').height(), 10) + 60);
      if (ht > 140 && ht < 150) {
        ht += 40;
      }
      const el = document.getElementById('orderTableId');
      if (el && el.scrollWidth > el.clientWidth) {
        ht = ht + 11;
      }
      if (ht > 650) {
        ht = 650;
      }
      if (ht < 140) {
        ht = 142;
      }
      this.resizerHeight = ht + 'px';
      $('#orderTableId').css('height', this.resizerHeight);
      this.cdr.markForCheck();
    }, 10);
  }

  /* ---------------------------- Broadcast messages ----------------------------------*/
  receiveMessage($event): void {
    if ($event === 'bulk') {
      if (this.tree.length === 0) {
        this.initTree();
      } else {
        this.loadOrder();
      }
    } else {
      if (this.pageView === 'bulk' && $event !== this.pageView) {
        this.getOrders({
          controllerId: this.schedulerIds.selected,
          states: this.getState()
        });
      }
      this.resetCheckBox();
    }
    this.pageView = $event;
    if (this.pageView === 'list') {
      this.updatePanelHeight();
    }
  }

  showPanelFunc(value: any): void {
    this.showPanelObj = value;
    if (this.selectedIndex === 0) {
      this.loadOrderHistory();
    } else {
      this.loadAuditLogs();
    }
  }

  hideAuditPanel(): void {
    this.showPanelObj = undefined;
  }

  tabChange($event): void {
    if ($event.index === 0) {
      this.loadOrderHistory();
    } else {
      this.loadAuditLogs();
    }
  }

  loadOrderHistory(): void {
    const obj = {
      controllerId: this.schedulerIds.selected,
      orders: [{workflowPath: this.showPanelObj.workflowId.path, orderId: this.showPanelObj.orderId}],
      limit: this.preferences.maxHistoryPerOrder
    };
    this.coreService.post('orders/history', obj).subscribe((res: any) => {
      this.history = res.history;
      this.cdr.markForCheck();
    });
  }

  loadAuditLogs(): void {
    this.showPanelObj.loading = true;
    let obj = {
      controllerId: this.schedulerIds.selected,
      objectTypes: ['ORDER'],
      objectName: this.showPanelObj.orderId,
      limit: this.preferences.maxAuditLogPerObject
    };
    this.coreService.post('audit_log', obj).subscribe({
      next: (res: any) => {
        this.auditLogs = res.auditLog;
        this.showPanelObj.loading = false;
        this.cdr.markForCheck();
      }, error: () => { this.showPanelObj.loading = false; this.cdr.markForCheck(); }
    });
  }

  showPanelFuc(order): void {
    if (order.arguments && !order.arguments[0]) {
      order.arguments = Object.entries(order.arguments).map(([k, v]) => {
        if (v && isArray(v)) {
          v.forEach((list, index) => {
            v[index] = Object.entries(list).map(([k1, v1]) => {
              return {name: k1, value: v1};
            });
          });
        }
        return {name: k, value: v};
      });
    }
    order.show = true;
    this.updatePanelHeight();
  }

  hidePanelFuc(order): void {
    order.show = false;
    this.updatePanelHeight();
  }

  expandDetails(): void {
    const orders = this.getCurrentData(this.data, this.orderFilters);
    for (let i in orders) {
      if (orders[i].arguments && !orders[i].arguments[0]) {
        orders[i].arguments = Object.entries(orders[i].arguments).map(([k, v]) => {
          if (v && isArray(v)) {
            v.forEach((list, index) => {
              v[index] = Object.entries(list).map(([k1, v1]) => {
                return {name: k1, value: v1};
              });
            });
          }
          return {name: k, value: v};
        });
      }
      orders[i].show = true;
    }
    this.updatePanelHeight();
  }

  collapseDetails(): void {
    const orders = this.getCurrentData(this.data, this.orderFilters);
    orders.forEach((order) => {
      order.show = false;
    });
    this.updatePanelHeight();
  }

  changeStatus(state): void {
    this.orderFilters.filter.state = state;
    if (this.pageView === 'bulk') {
      return;
    }
    this.loading = false;
    this.getOrders({controllerId: this.schedulerIds.selected, states: this.getState()});
  }

  selectAgents(list): void {
    this.orderFilters.filter.agentNames = list;
    if (this.pageView === 'bulk') {
      return;
    }
    this.loading = false;
    this.getOrders({controllerId: this.schedulerIds.selected, states: this.getState()});
  }

  isAgentFilterVisible(): boolean {
    return this.agentFilterStates.includes(this.orderFilters.filter.state);
  }

  openAgentSelectbox(): void {
    $('#order-agent-select').click();
  }

  changeDate(date): void {
    this.orderFilters.filter.date = date;
    this.loading = false;
    if (this.pageView === 'bulk') {
      this.loadOrder();
    } else {
      this.getOrders({controllerId: this.schedulerIds.selected, states: this.getState()});
    }
  }

  changeDateFilter(isValid, type: string): void {
    if (isValid) {
      if (this.pageView === 'bulk') {
        this.loadOrder();
      } else {
        this.loading = false;
        this.getOrders({controllerId: this.schedulerIds.selected, states: this.getState()});
      }
    } else {
      if (type == 'FROM') {
        this.orderFilters.filter.stateDateFrom = null;
      } else {
        this.orderFilters.filter.stateDateTo = null;
      }
    }
  }

  /* ----------------------------Begin Action ----------------------------------*/

  sort(key): void {
    this.orderFilters.reverse = !this.orderFilters.reverse;
    this.orderFilters.filter.sortBy = key;
    this.data = this.orderPipe.transform(this.data, this.orderFilters.filter.sortBy, this.orderFilters.reverse);
    this.resetCheckBox();
  }

  pageIndexChange($event: number): void {
    this.orderFilters.currentPage = $event;
    if (this.object.mapOfCheckedId.size !== this.data.length) {
      this.resetCheckBox();
    }
  }

  pageSizeChange($event: number): void {
    this.orderFilters.entryPerPage = $event;
    if (this.object.mapOfCheckedId.size !== this.data.length) {
      if (this.object.checked) {
        this.checkAll(true);
      }
    }
  }

  getCurrentData(list, filter): Array<any> {
    const entryPerPage = filter.entryPerPage || this.preferences.entryPerPage;
    return list.slice((entryPerPage * (filter.currentPage - 1)), (entryPerPage * filter.currentPage));
  }

  searchInResult(): void {
    this.data = this.orderFilters.searchText ? this.searchPipe.transform(this.orders, this.orderFilters.searchText, this.searchableProperties) : this.orders;
    this.data.forEach((value: any) => {
      const workflowKey = this.getLastPartOfWorkflow(value.workflowId.path);

      if (this.workflowTagsPerWorkflow && this.workflowTagsPerWorkflow[workflowKey]) {
        value.filteredTags = this.workflowTagsPerWorkflow[workflowKey]
          .filter((tag: string) => tag?.toLowerCase().includes(this.orderFilters.searchText?.toLowerCase()));
      }
    });
    this.data = [...this.data];
  }

  showPanel(): void {
    this.sideView.orderOverview.show = true;
    const dom = $('#rightPanel1');
    dom.removeClass('fade-in m-l-xs');
    dom.find('.parent .child').addClass('col-xxl-3 col-lg-4').removeClass('col-xxl-2 col-lg-3');
    $('#leftPanel1').removeClass('sidebar-hover-effect');
  }

  hidePanel(): void {
    this.sideView.orderOverview.show = false;
    const dom = $('#rightPanel1');
    dom.addClass('m-l-xs fade-in');
    dom.find('.parent .child').removeClass('col-xxl-3 col-lg-4').addClass('col-xxl-2 col-lg-3');
    $('#leftPanel1').addClass('sidebar-hover-effect');
  }

  resetPanel(): void {
    const rsHt = this.saveService.resizerHeight ? JSON.parse(this.saveService.resizerHeight) || {} : {};
    if (rsHt.orderOverview) {
      delete rsHt.orderOverview;
      this.saveService.setResizerHeight(rsHt);
      this.saveService.save();
    }
    this._updatePanelHeight();
  }

  updatePanelHeight(): void {
    const rsHt = this.saveService.resizerHeight ? JSON.parse(this.saveService.resizerHeight) || {} : {};
    if (rsHt.orderOverview) {
      $('#orderTableId').css('height', rsHt.orderOverview);
    } else {
      this._updatePanelHeight();
    }
  }

  submitTransaction(type, state): void {
    const obj: any = {
      controllerId: this.schedulerIds.selected,
      folders: [],
      states: state === 'COMPLETED' ? ['FINISHED', 'CANCELLED'] : [state]
    };
    let paths;
    if (this.child) {
      if (this.child.defaultSelectedKeys.length === 0) {
        this.child.defaultSelectedKeys = ['/'];
      }
      paths = this.child.defaultSelectedKeys;
    } else {
      paths = this.orderFilters.selectedkeys;
    }
    for (let x in paths) {
      obj.folders.push({folder: paths[x], recursive: false});
    }
    let operation = this.orderOverviewAction[type];
    let url = this.orderOverviewAction[type].toLowerCase();
    if (operation && operation.match(/WithKill/)) {
      obj.kill = true;

      operation = operation.match(/cancel/) ? 'Cancel' : 'Suspend';
      url = operation === 'Cancel' ? 'cancel' : 'suspend';
    }
    if (operation.match(/Terminate/)) {
      url = 'remove_when_terminated';
    }
    if (!operation.match(/continue/)) {
      if (this.orderFilters.filter.date !== 'ALL') {
        obj.dateTo = this.orderFilters.filter.date;
        if (this.orderFilters.filter.date === '2d') {
          obj.dateFrom = '1d';
        }
        obj.timeZone = this.preferences.zone;
      }
    }
    this.preformAction(operation, url, obj, () => {
      delete this.orderOverviewAction[type];
    });
  }

  selectAll(): void {
    this.data.forEach(item => {
      this.object.mapOfCheckedId.set(item.orderId, item);
    });
    this.refreshCheckedStatus(true);
  }

  checkAll(value: boolean): void {
    if (value && this.data.length > 0) {
      const orders = this.getCurrentData(this.data, this.orderFilters);
      orders.forEach(item => {
        this.object.mapOfCheckedId.set(item.orderId, item);
      });
    } else {
      this.object.mapOfCheckedId.clear();
    }
    this.refreshCheckedStatus();
  }

  onItemChecked(order: any, checked: boolean): void {
    if (!checked && this.object.mapOfCheckedId.size > (this.orderFilters.entryPerPage || this.preferences.entryPerPage)) {
      const orders = this.getCurrentData(this.data, this.orderFilters);
      if (orders.length < this.data.length) {
        this.object.mapOfCheckedId.clear();
        orders.forEach(item => {
          this.object.mapOfCheckedId.set(item.orderId, item);
        });
      }
    }
    if (checked) {
      this.object.mapOfCheckedId.set(order.orderId, order);
    } else {
      this.object.mapOfCheckedId.delete(order.orderId);
    }
    this.refreshCheckedStatus();
  }

  refreshCheckedStatus(allOrder = false): void {
    const orders = allOrder ? this.data : this.getCurrentData(this.data, this.orderFilters);
    this.object.checked = this.object.mapOfCheckedId.size === orders.length;
    this.object.isCancel = false;
    this.object.isCancelWithKill = false;
    this.object.isModify = true;
    this.object.isModifyStartTime = true;
    this.object.isSuspend = true;
    this.object.isSuspendWithKill = false;
    this.object.isTerminate = true;
    this.object.isContinue = true;
    this.object.isResume = true;
    this.object.isSuspendSoftly = true;
    this.object.isSuspendReset = true;
    this.object.isSuspendWithResetAndKill = false;
    this.object.isPriority = false;
    let workflow = null;
    let count = 0;
    this.object.mapOfCheckedId.forEach(order => {
      if (!order.isContinuable) {
        this.object.isContinue = false;
      }
      if (order.state) {
        if (order.state._text !== 'SUSPENDED' && order.state._text !== 'FAILED') {
          this.object.isResume = false;
        } else {
          if (!((order.state._text == 'SUSPENDED' && this.permission.currentController.orders.suspendResume)
            || (order.state._text == 'FAILED' && this.permission.currentController.orders.resumeFailed))) {
            this.object.isResume = false;
          }
        }
        if ((order.state._text !== 'FINISHED' && order.state._text !== 'CANCELLED') || (order.positionString && order.positionString.match('/fork'))) {
          this.object.isTerminate = false;
        }
        if (order.state._text !== 'RUNNING' && order.state._text !== 'INPROGRESS' && order.state._text !== 'WAITING'
          && order.state._text !== 'PENDING' && order.state._text !== 'SCHEDULED' && order.state._text !== 'PROMPTING') {
          this.object.isSuspend = false;
        }
        if (order.state._text === 'FINISHED' || order.state._text === 'CANCELLED') {
          this.object.isCancel = true;
        }
        if (order.state._text === 'RUNNING') {
          this.object.isCancelWithKill = true;
          this.object.isSuspendWithKill = true;
          this.object.isSuspendWithResetAndKill = true;
        }
        if (order.state._text === 'PROMPTING') {
          ++count;
        }
        if (order.state._text !== 'SCHEDULED' && order.state._text !== 'PENDING' && order.state._text !== 'BLOCKED') {
          this.object.isModify = false;
          this.object.isModifyStartTime = false;
        }
        if (!workflow) {
          workflow = order.workflowId.path;
        } else if (workflow !== order.workflowId.path) {
          this.object.isModify = false;
        }
        if (order.state._text !== 'RUNNING' && order.state._text !== 'INPROGRESS' && order.state._text !== 'WAITING'
          && order.state._text !== 'PENDING' && order.state._text !== 'SCHEDULED' && order.state._text !== 'PROMPTING' && order.state._text !== 'FAILED') {
          this.object.isSuspendSoftly = false;
        }
        if (order.state._text !== 'INPROGRESS' && order.state._text !== 'WAITING' && order.state._text !== 'PROMPTING' && order.state._text !== 'RUNNING') {
          this.object.isSuspendReset = false;
        }

      }
    });
    if (count == this.object.mapOfCheckedId.size && this.object.mapOfCheckedId.size > 0) {
      this.object.isPrompt = true;
    }
    this.object.isAllFailed = this.object.mapOfCheckedId.size > 0
      && Array.from(this.object.mapOfCheckedId.values()).every((order: any) => order.state?._text === 'FAILED');
    this.object.indeterminate = this.object.mapOfCheckedId.size > 0 && !this.object.checked;
  }

  modifyAllOrder(): void {
    const order = this.object.mapOfCheckedId.values().next().value;
    this.coreService.post('workflow', {
      controllerId: this.schedulerIds.selected,
      workflowId: order.workflowId
    }).subscribe((res: any) => {
      order.requirements = res.workflow.orderPreparation;
      this.modal.create({
        nzTitle: undefined,
        nzContent: ChangeParameterModalComponent,
        nzClassName: 'lg',
        nzData: {
          schedulerId: this.schedulerIds.selected,
          orders: this.object.mapOfCheckedId,
          orderPreparation: order.requirements,
          workflow: res.workflow
        },
        nzFooter: null,
        nzClosable: false,
        nzMaskClosable: false
      });
      this.cdr.markForCheck();
    });
  }

  modifyAllStartTime(): void {
    this.modal.create({
      nzTitle: undefined,
      nzContent: ModifyStartTimeModalComponent,
      nzClassName: 'lg',
      nzData: {
        schedulerId: this.schedulerIds.selected,
        preferences: this.preferences,
        orders: this.object.mapOfCheckedId,
      },
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: false
    }).afterClose.subscribe(result => {
      if (result) {
        this.isProcessing = true;
        this.resetAction(5000);
        this.resetCheckBox();
        this.cdr.markForCheck();
      }
    });
  }

  terminateAllOrder(): void {
    this._bulkOperation('Terminate', 'remove_when_terminated');
  }

  suspendAllOrder(isKill = false, isReset = false): void {
    this._bulkOperation('Suspend', 'suspend', isKill, isReset);
  }

  resumeAllOrder(): void {
    const resumableOrders = new Map();
    this.object.mapOfCheckedId.forEach((order) => {
      if (order.isResumable) {
        resumableOrders.set(order.orderId, order);
      }
    });

    if (resumableOrders.size === 1) {
      const modal = this.modal.create({
        nzTitle: undefined,
        nzContent: ResumeOrderModalComponent,
        nzClassName: 'x-lg',
        nzData: {
          preferences: this.preferences,
          schedulerId: this.schedulerIds.selected,
          orders: resumableOrders
        },
        nzFooter: null,
        nzClosable: false,
        nzMaskClosable: false
      });
      modal.afterClose.subscribe(result => {
        if (result) {
          this.isProcessing = true;
          this.resetAction(5000);
          this.resetCheckBox();
          this.cdr.markForCheck();
        }
      });
    } else {
      const modal = this.modal.create({
        nzTitle: undefined,
        nzContent: AllOrderResumeModelComponent,
        nzClassName: 'lg',
        nzData: {
          preferences: this.preferences,
          controllerId: this.schedulerIds.selected,
          orders: resumableOrders,
          isFromWorkflow: false
        },
        nzFooter: null,
        nzClosable: false,
        nzMaskClosable: false
      });
      modal.afterClose.subscribe(result => {
        if (result) {
          this.isProcessing = true;
          this.resetAction(5000);
          this.resetCheckBox();
          this.cdr.markForCheck();
        }
      });
    }
  }


  continueAllOrder(): void {
    this._bulkOperation('Continue', 'continue', false);
  }

  cancelAllOrder(isKill = false): void {
    this._bulkOperation('Cancel', 'cancel', isKill);
  }

  confirmAllOrder(): void {
    this._bulkOperation('Confirm', 'confirm', false);
  }

  _bulkOperation(operation, url, isKill = false, isReset = false): void {
    const obj: any = {
      controllerId: this.schedulerIds.selected
    };
    if (isKill) {
      obj.kill = true;
    }
    if (isReset) {
      obj.reset = true;
    }
    if (operation === 'add') {
      obj.orders = [];
    } else {
      obj.orderIds = [];
    }

    this.object.mapOfCheckedId.forEach((order) => {
      if (operation === 'Suspend' && !order.isSuspendible) {
        return;
      }
      if (obj.orderIds) {
        obj.orderIds.push(order.orderId);
      } else {
        obj.orders.push({
          workflowPath: order.workflowId.path,
          orderId: order.orderId,
          scheduledFor: 'now'
        });
      }
    });

    this.preformAction(operation, url, obj);
  }

  private preformAction(operation, url, obj, cb = null): void {
    const filteredOrders = operation === 'Suspend' ? {
      ...obj,
      orderIds: obj.orderIds?.filter(orderId => {
        const order = this.object.mapOfCheckedId.get(orderId);
        return order && order.isSuspendible;
      }),
      orders: obj.orders?.filter(order => {
        const orderInMap = this.object.mapOfCheckedId.get(order.orderId);
        return orderInMap && orderInMap.isSuspendible;
      })
    } : obj;

    if (this.preferences.auditLog) {
      const comments = {
        radio: 'predefined',
        type: 'Order',
        operation,
        name: ''
      };
      const modal = this.modal.create({
        nzTitle: undefined,
        nzContent: CommentModalComponent,
        nzClassName: 'lg',
        nzData: {
          comments,
          obj: filteredOrders,
          url: 'orders/' + url
        },
        nzFooter: null,
        nzClosable: false,
        nzMaskClosable: false
      });
      modal.afterClose.subscribe(result => {
        if (result) {
          if (cb) {
            cb();
          }
          this.isProcessing = true;
          this.resetAction(5000);
          this.resetCheckBox();
          this.cdr.markForCheck();
        }
      });
    } else {
      if (operation === 'Confirm') {
        this.confirmOrder(filteredOrders, url, cb);
      } else {
        this.isProcessing = true;
        this.coreService.post('orders/' + url, filteredOrders).subscribe({
          next: () => {
            if (cb) {
              cb();
            }
            this.resetCheckBox();
            this.resetAction(5000);
            this.cdr.markForCheck();
          },
          error: () => this.resetAction()
        });
      }
    }
  }

  confirmOrder(obj, url, cb): void {
    const modal = this.modal.create({
      nzTitle: undefined,
      nzContent: ConfirmModalComponent,
      nzData: {
        title: 'confirm',
        question: 'order.message.confirmAllSelectedOrders'
      },
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: false
    });
    modal.afterClose.subscribe((result) => {
      if (result) {
        this.isProcessing = true;
        this.cdr.markForCheck();
        this.coreService.post('orders/' + url, obj).subscribe({
          next: () => {
            if (cb) {
              cb();
            }
            this.resetCheckBox();
            this.resetAction(5000);
            this.cdr.markForCheck();
          }, error: () => this.resetAction()
        });
      }
    });
  }

  resetCheckBox(): void {
    this.object = {
      mapOfCheckedId: new Map(),
      checked: false,
      indeterminate: false,
      isModify: false,
      isModifyStartTime: false,
      isTerminate: false,
      isCancel: false,
      isCancelWithKill: false,
      isSuspend: false,
      isSuspendWithKill: false,
      isContinue: false,
      isResume: false,
      isPrompt: false,
      isSuspendSoftly: false,
      isSuspendReset: false,
      isSuspendWithResetAndKill: false,
      isPriority: false,
      isAllFailed: false
    };
  }

  exportToExcel(): void {
    let workflow = '', order = '', status = '', position = '', scheduledFor = '';
    this.translate.get('order.label.workflow').subscribe(translatedValue => {
      workflow = translatedValue;
    });
    this.translate.get('order.label.orderId').subscribe(translatedValue => {
      order = translatedValue;
    });
    this.translate.get('order.label.state').subscribe(translatedValue => {
      status = translatedValue;
    });
    this.translate.get('workflow.label.label').subscribe(translatedValue => {
      position = translatedValue;
    });
    this.translate.get('order.label.scheduledFor').subscribe(translatedValue => {
      scheduledFor = translatedValue;
    });

    let data = [];
    for (let i = 0; i < this.data.length; i++) {
      let obj: any = {};
      obj[order] = this.data[i].orderId;
      obj[workflow] = this.data[i].workflowId.path;
      obj[position] = this.data[i].label || this.data[i].positionString;
      this.translate.get(this.data[i].state._text).subscribe(translatedValue => {
        obj[status] = translatedValue;
      });
      if (!this.data[i].scheduledNever) {
        obj[scheduledFor] = this.coreService.stringToDate(this.preferences, this.data[i].scheduledFor);
      } else {
        this.translate.get('common.label.never').subscribe(translatedValue => {
          obj[scheduledFor] = translatedValue;
        });
      }
      data.push(obj);
    }
    this.excelService.exportAsExcelFile(data, 'JS7-orders');
  }

  switchToSpecificDate(): void {
    this.orderFilters.isRelative = false;
  }

  switchToRelativeDate(): void {
    this.orderFilters.isRelative = true;
  }

  /* ================================= End Action ============================*/

  private resetAction(time = 100): void {
    if (this.isProcessing) {
      setTimeout(() => {
        this.isProcessing = false;
        this.cdr.markForCheck();
      }, time);
    }
  }

  reload(): void {
    if (this.reloadState === 'no') {
      this.orders = [];
      this.data = [];
      this.reloadState = 'yes';
      this.loading = true;
      this.pendingHTTPRequests$.next();
    } else if (this.reloadState === 'yes') {
      this.loading = false;
      this.getOrders({controllerId: this.schedulerIds.selected, states: this.getState()});
    }
  }

  private fetchTags(): void {
    this.coreService.post('workflows/tag/search', {
      search: '',
      controllerId: this.schedulerIds.selected
    }).subscribe((res) => {
      this.tags = res.results;
      this.cdr.markForCheck();
    });
  }

  private fetchOrderTags(): void {
    this.coreService.post('orders/tag/search', {
      search: '',
      controllerId: this.schedulerIds.selected
    }).subscribe((res) => {
      this.orderTags = res.results;
      this.cdr.markForCheck();
    });
  }

  selectAllOrderTags(): void {
    this.coreService.post('orders/tag/search', {
      search: '',
      controllerId: this.schedulerIds.selected
    }).subscribe({
      next: (res: any) => {
        let allTags = res.results;
        this.coreService.allOrderTagsSelected = true;
        // this.coreService.selectedOrderTags.forEach(tag => {
        //   this.coreService.checkedOrderTags.add(tag.name)
        // });
        let index = 0;
        const chunkSize = 200;
        const intervalId = setInterval(() => {
          if (index < allTags.length) {
            const chunk = allTags.slice(index, index + chunkSize);
            // Ensure unique tags in selectedOrderTags
            chunk.forEach(tag => {
              // Only add the tag if it's not already in selectedOrderTags
              if (!this.coreService.selectedOrderTags.some(existingTag => existingTag.name === tag.name)) {
                this.coreService.selectedOrderTags.push(tag);
                this.coreService.checkedOrderTags.add(tag.name);
              }
            });
            index += chunkSize;
          } else {
            clearInterval(intervalId);
          }
        }, 200);
        this.getOrders({
          controllerId: this.schedulerIds.selected,
          states: this.getState()
        });
        this.cdr.markForCheck();
      }
    });
  }

  removeAllOrderTags(): void {
    this.coreService.selectedOrderTags = [];
    this.coreService.checkedOrderTags.clear();
    this.getOrders({
      controllerId: this.schedulerIds.selected,
      states: this.getState()
    });
  }

  selectOrderTag(tag: string): void {
    this.coreService.checkedOrderTags.clear();
    this.coreService.checkedOrderTags.add(tag);
    this.getOrders({
      controllerId: this.schedulerIds.selected,
      states: this.getState()
    });
  }

  selectAllTags(): void {
    this.coreService.post('workflows/tag/search', {
      search: '',
      controllerId: this.schedulerIds.selected
    }).subscribe({
      next: (res: any) => {
        let allTags = res.results;
        this.coreService.allTagsSelected = true;
        // this.coreService.selectedTags.forEach(tag => {
        //   this.coreService.checkedTags.add(tag.name)
        // });
        let index = 0;
        const chunkSize = 200;
        const intervalId = setInterval(() => {
          if (index < allTags.length) {
            const chunk = allTags.slice(index, index + chunkSize);
            // Ensure unique tags in selectedTags and workflowTags
            chunk.forEach(tag => {
              // Only add the tag if it's not already in selectedTags or workflowTags
              if (!this.coreService.selectedTags.some(existingTag => existingTag.name === tag.name)) {
                this.coreService.selectedTags.push(tag);
                this.coreService.checkedTags.add(tag.name);
              }
            });
            index += chunkSize;
          } else {
            clearInterval(intervalId);
          }
        }, 200);
        this.getOrders({
          controllerId: this.schedulerIds.selected,
          states: this.getState()
        });
        this.cdr.markForCheck();
      }
    });
  }

  removeAllTags(): void {
    this.coreService.selectedTags = [];
    this.coreService.checkedTags.clear();
    this.getOrders({
      controllerId: this.schedulerIds.selected,
      states: this.getState()
    });
  }
  switchToTagging(flag): void {
    this.orderFilters.tagType = flag;
    const obj: any = {
      controllerId: this.schedulerIds.selected,
      states: this.getState()
    };
    if (flag === 'orderTags') {
      if(Array.from(this.coreService.checkedOrderTags).length > 0){
        obj.orderTags = Array.from(this.coreService.checkedOrderTags);
      }
    } else {
      if(Array.from(this.coreService.checkedTags).length > 0){
        obj.workflowTags = Array.from(this.coreService.checkedTags);
      }
    }
    this.getOrders(obj);
    if (obj.workflowTags?.length > 0 || obj.orderTags?.length > 0) {
    } else {
      this.searchInResult();
    }
  }

  onTagChecked(tag: string, checked: boolean): void {
    if (checked) {
      this.coreService.checkedTags.add(tag);
    } else {
      this.coreService.checkedTags.delete(tag);
    }
    this.updateSelectAllTags()
    this.getOrders({ controllerId: this.schedulerIds.selected, states: this.getState() });
  }

  onOrderTagChecked(tag: string, checked: boolean): void {
    if (checked) {
      this.coreService.checkedOrderTags.add(tag);
    } else {
      this.coreService.checkedOrderTags.delete(tag);
    }
    this.updateSelectAllOrderTags()
    this.getOrders({ controllerId: this.schedulerIds.selected, states: this.getState() });
  }

  updateSelectAllTags(): void {
    this.coreService.allTagsSelected = this.coreService.selectedTags.length === this.coreService.checkedTags.size;
  }

  updateSelectAllOrderTags(): void {
    this.coreService.allOrderTagsSelected = this.coreService.selectedOrderTags.length === this.coreService.checkedOrderTags.size;
  }

  selectTags(): void {
    const temp = this.coreService.clone(this.coreService.selectedTags);
    this.modal.create({
      nzTitle: undefined,
      nzContent: CreateTagModalComponent,
      nzClassName: 'lg',
      nzAutofocus: null,
      nzData: {
        preferences: this.preferences,
        filters: this.orderFilters,
        controllerId: this.schedulerIds.selected
      },
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: false
    }).afterClose.subscribe(res => {
      if (res) {
        const obj: any = {
          controllerId: this.schedulerIds.selected
        };
        this.coreService.selectedTags.forEach(tag => {
          let flag = true;
          for (let i = 0; i < temp.length; i++) {
            if (tag.name == temp[i].name) {
              temp.splice(i, 1);
              flag = false;
              break;
            }
          }
          if (flag) {
            this.coreService.checkedTags.add(tag.name);
          }
        });
        obj.workflowTags = Array.from(this.coreService.checkedTags);
        this.searchByTags(obj);
      }
    });

  }

  private searchByTags(obj): void {
    this.getOrders(obj);
    this.hidePanel();
    this.searchInResult();
  }
  selectOrderTags(): void {
    const temp = this.coreService.clone(this.coreService.selectedOrderTags);
    this.modal.create({
      nzTitle: undefined,
      nzContent: CreateTagModalComponent,
      nzClassName: 'lg',
      nzAutofocus: null,
      nzData: {
        preferences: this.preferences,
        filters: this.orderFilters,
        controllerId: this.schedulerIds.selected
      },
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: false
    }).afterClose.subscribe(res => {
      if (res) {
        const obj: any = {
          controllerId: this.schedulerIds.selected
        };
        this.coreService.selectedOrderTags.forEach(tag => {
          let flag = true;
          for (let i = 0; i < temp.length; i++) {
            if (tag.name == temp[i].name) {
              temp.splice(i, 1);
              flag = false;
              break;
            }
          }
          if (flag) {
            this.coreService.checkedOrderTags.add(tag.name);
          }
        });
        obj.orderTags = Array.from(this.coreService.checkedOrderTags);
        this.searchByOrderTags(obj);
      }
    });

  }
  private searchByOrderTags(obj): void {
    this.getOrders(obj);
    this.hidePanel();
    this.searchInResult();
  }

  objectTreeSearch() {
    $('#overViewTagSearch').focus();
    $('#overViewOrderTagSearch').focus();
    $('.order-overview-tag  a').addClass('hide-on-focus');
  }

  objectOrderTreeSearch() {
    $('#overViewTagSearch').focus();
    $('#overViewOrderTagSearch').focus();
    $('.order-overview-tag  a').addClass('hide-on-focus');
  }

  clearSearchInput(): void {
    this.searchTag.tags = [];
    this.searchTag.text = '';
    $('.order-overview-tag  a').removeClass('hide-on-focus');
  }


  clearOrderSearchInput(): void {
    this.searchOrderTag.tags = [];
    this.searchOrderTag.text = '';
    $('.order-overview-tag  a').removeClass('hide-on-focus');
  }


  onSearchInput(value: string): void {
    this.searchTag.loading = true;
    this.coreService.post('workflows/tag/search', {
      search: value,
      controllerId: this.schedulerIds.selected
    }).subscribe((res) => {
      this.searchTag.tags = res.results;
      this.searchTag.loading = false;
      this.cdr.markForCheck();
    });
  }

  onOrderSearchInput(value: string): void {
    this.searchOrderTag.loading = true;
    this.coreService.post('orders/tag/search', {
      search: value,
      controllerId: this.schedulerIds.selected
    }).subscribe((res) => {
      this.searchOrderTag.tags = res.results;
      this.searchOrderTag.loading = false;
      this.cdr.markForCheck();
    });
  }

  selectTagOnSearch(tag: any): void {
    this.selectTag(tag.name);
    this.searchTag.text = '';
  }

  selectTag(tag: string): void {
    this.coreService.checkedTags.clear();
    this.coreService.checkedTags.add(tag);
    this.loadOrder();
  }
  selectOrderTagOnSearch(tag: any): void {
    this.selectOrderTag(tag.name);
    this.searchOrderTag.text = '';
  }

  toggleSelectAllTags(selectAll: boolean): void {
    this.coreService.allTagsSelected = selectAll;
    if (selectAll) {
      this.coreService.selectedTags.forEach(tag => {
        this.coreService.checkedTags.add(tag.name);
      });
    } else {
      this.coreService.checkedTags.clear();
    }
    const sortedTagNames = this.coreService.getSortedTags();
    this.coreService.selectedTags.sort((a, b) => {
      return sortedTagNames.indexOf(a.name) - sortedTagNames.indexOf(b.name);
    });
    this.updateWorkflowsAndOrdersByTags();
  }


  toggleSelectAllOrderTags(selectAll: boolean): void {
    this.coreService.allOrderTagsSelected = selectAll;
    if (selectAll) {
      this.coreService.selectedOrderTags.forEach(tag => {
        this.coreService.checkedOrderTags.add(tag.name);
      });
    } else {
      this.coreService.checkedOrderTags.clear();
    }
    this.updateWorkflowsAndOrdersByOrderTags();
  }

  private updateWorkflowsAndOrdersByTags(): void {
    const workflowTags = Array.from(this.coreService.checkedTags);
    const obj: any = {
      controllerId: this.schedulerIds.selected
    };
    if(workflowTags.length > 0){
      obj.workflowTags = workflowTags;
    }
    this.getOrders({ controllerId: this.schedulerIds.selected, states: this.getState() });
  }

  private updateWorkflowsAndOrdersByOrderTags(): void {
    const orderTags = Array.from(this.coreService.checkedOrderTags);
    const obj: any = {
      controllerId: this.schedulerIds.selected
    };
    if(orderTags.length > 0){
      obj.orderTags = orderTags;
    }
    this.getOrders({ controllerId: this.schedulerIds.selected, states: this.getState() });
  }

  getLastPartOfWorkflow(workflow: string): string {
    if (workflow) {
      const parts = workflow.split('/');
      return parts[parts.length - 1]; // Return the last part
    }
    return '';
  }

  modifyPriority(): void {
      this.modal.create({
        nzTitle: undefined,
        nzContent: PriorityModalComponent,
        nzClassName: 'lg',
        nzData: {
          schedulerId: this.schedulerIds.selected,
          orders: this.object.mapOfCheckedId,
          preferences: this.preferences
        },
        nzFooter: null,
        nzClosable: false,
        nzMaskClosable: false
      }).afterClose.subscribe(result => {
        if (result) {
          this.isProcessing = true;
          this.resetAction(5000);
          this.resetCheckBox();
          this.cdr.markForCheck();
        }
      });
  }

  getPriorityLabel(value: number): string {
    const match = this.priorities.find(opt => opt.value === value);
    return match ? match.label : '';
  }

  helpPage(): void{
    this.coreService.openHelpPage('orders-overview');
  }
}
