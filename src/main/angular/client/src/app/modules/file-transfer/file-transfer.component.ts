import { ChangeDetectorRef, Component, EventEmitter, inject, Input, Output, ViewContainerRef} from '@angular/core';
import {Subject, Subscription} from 'rxjs';
import {isEmpty, extend, clone} from 'underscore';
import {NZ_MODAL_DATA, NzModalRef, NzModalService} from 'ng-zorro-antd/modal';
import {ActivatedRoute, Router} from '@angular/router';
import {takeUntil} from 'rxjs/operators';
import {EditFilterModalComponent} from '../../components/filter-modal/filter.component';
import {AuthService} from '../../components/guard';
import {CoreService} from '../../services/core.service';
import {DataService} from '../../services/data.service';
import {SaveService} from '../../services/save.service';
import {SearchPipe, OrderPipe} from '../../pipes/core.pipe';
import {FileTransferService} from '../../services/file-transfer.service';
import { HelpViewerComponent } from 'src/app/components/help-viewer/help-viewer.component';
import { YadeExportOptionComponent } from '../history/history.component';
import { TranslateService } from '@ngx-translate/core';
import { ExcelService } from 'src/app/services/excel.service';

declare const $;

@Component({
  standalone: false,
  selector: 'app-modal-content',
  templateUrl: './filter-dialog.html',

})
export class FilterModalComponent {
  readonly modalData: any = inject(NZ_MODAL_DATA);
  allFilter: any;
  new: any;
  edit = false
  filter: any

  schedulerIds: any = {};
  preferences: any = {};
  permission: any = {};
  name: string;

  constructor(private authService: AuthService, public activeModal: NzModalRef, private cdr: ChangeDetectorRef) {
  }

  ngOnInit(): void {
    this.allFilter = this.modalData.allFilter;
    this.new = this.modalData.new;
    this.edit = this.modalData.edit;
    this.filter = this.modalData.filter;
    this.preferences = JSON.parse(sessionStorage['preferences']) || {};
    this.schedulerIds = JSON.parse(this.authService.scheduleIds) || {};
    this.permission = JSON.parse(this.authService.permission) || {};
    if (this.new) {
      this.filter = {
        radio: 'planned',
        planned: 'today',
        shared: false
      };
    } else {
      this.filter.radio = 'planned';
      this.name = clone(this.filter.name);
    }
  }

  cancel(obj): void {
    if (obj) {
      this.activeModal.close(obj);
    } else {
      this.activeModal.destroy();
    }
  }
}

@Component({
  standalone: false,
  selector: 'app-file-transfer-form-template',
  templateUrl: './form-template.html',

})
export class FileTransferSearchComponent {
  @Input() schedulerIds: any;
  @Input() filter: any;
  @Input() preferences: any;
  @Input() allFilter: any;
  @Input() permission: any;
  @Input() isSearch: boolean;
  @Input() isHistory: boolean;

  @Output() onCancel: EventEmitter<any> = new EventEmitter();
  @Output() onSearch: EventEmitter<any> = new EventEmitter();

  dateFormat: any;
  existingName: any;
  submitted = false;
  isUnique = true;
  allhosts: any;
  sourceProtocol: any = [];
  targetProtocol: any = [];
  workflowTree: any = [];

  stateOptions = [
    {status: 'SUCCESSFUL', text: 'successful', checked: false},
    {status: 'FAILED', text: 'failed', checked: false},
    {status: 'INCOMPLETE', text: 'incomplete', checked: false}
  ];
  selectedStates: string[] = [];
  selectedOperations: string[] = [];
  operationOptions = [
    {status: 'COPY', text: 'copy', checked: false},
    {status: 'MOVE', text: 'move', checked: false},
    {status: 'GETLIST', text: 'getList', checked: false},
    {status: 'RENAME', text: 'rename', checked: false}
  ];

  constructor(private authService: AuthService, public coreService: CoreService, private modal: NzModalService, private cdr: ChangeDetectorRef) {
  }

  ngOnInit(): void {
    this.dateFormat = this.coreService.getDateFormat(this.preferences.dateFormat);
    if (this.filter.name) {
      this.existingName = this.coreService.clone(this.filter.name);
    }
    this.allhosts = this.coreService.getProtocols();
    this.getFolderTree();
    if (!this.filter.profiles) {
      this.filter.profiles = [];
    } else {
      let profiles = [];
      this.filter.profiles.forEach((name) => {
        profiles.push({name});
      });
      this.filter.profiles = profiles;
    }
    if (this.filter.profiles.length === 0) {
      this.addProfile();
    }

    if (!this.filter.sourceFiles) {
      this.filter.sourceFiles = [];
    } else {
      let sourceFiles = [];
      this.filter.sourceFiles.forEach((name) => {
        sourceFiles.push({name});
      });
      this.filter.sourceFiles = sourceFiles;
    }
    if (this.filter.sourceFiles.length === 0) {
      this.addSourcePath();
    }

    if (!this.filter.targetFiles) {
      this.filter.targetFiles = [];
    } else {
      let targetFiles = [];
      this.filter.targetFiles.forEach((name) => {
        targetFiles.push({name});
      });
      this.filter.targetFiles = targetFiles;
    }
    if (this.filter.targetFiles.length === 0) {
      this.addTargetPath();
    }

  if (this.filter.states && this.filter.states.length > 0) {
    this.selectedStates = [...this.filter.states];

    this.stateOptions = this.stateOptions.map(item => {
      return {
        ...item,
        checked: this.filter.states.indexOf(item.status) > -1
      };
    });
  } else {
    this.selectedStates = [];
  }

  if (this.filter.operations && this.filter.operations.length > 0) {
    this.selectedOperations = [...this.filter.operations];

    this.operationOptions = this.operationOptions.map(item => {
      return {
        ...item,
        checked: this.filter.operations.indexOf(item.status) > -1
      };
    });
  } else {
    this.selectedOperations = [];
  }
}

  getFolderTree(): void {
    this.coreService.post('tree', {
      controllerId: this.schedulerIds.selected,
      forInventory: false,
      types: ['WORKFLOW']
    }).subscribe((res) => {
      this.workflowTree = this.coreService.prepareTree(res, false);
      this.cdr.markForCheck();
    });
  }


  addProfile(): void {
    if (!this.coreService.isLastEntryEmpty(this.filter.profiles, 'name', '')) {
      this.filter.profiles.push({name: ''});
    }
  }

  removeProfile(index): void {
    this.filter.profiles.splice(index, 1)
  }

  addSourcePath(): void {
    if (!this.coreService.isLastEntryEmpty(this.filter.sourceFiles, 'name', '')) {
      this.filter.sourceFiles.push({name: ''});
    }
  }

  removeSourcePath(index): void {
    this.filter.sourceFiles.splice(index, 1)
  }

  addTargetPath(): void {
    if (!this.coreService.isLastEntryEmpty(this.filter.targetFiles, 'name', '')) {
      this.filter.targetFiles.push({name: ''});
    }
  }

  removeTargetPath(index): void {
    this.filter.targetFiles.splice(index, 1)
  }

  selectTime(time, isEditor = false, val = 'from'): void {
    this.coreService.selectTime(time, isEditor, this.filter, val);
  }

  checkFilterName(): void {
    this.isUnique = true;
    for (let i = 0; i < this.allFilter.length; i++) {
      if (this.filter.name === this.allFilter[i].name && this.authService.currentUserData === this.allFilter[i].account && this.filter.name !== this.existingName) {
        this.isUnique = false;
      }
    }
  }

  stateChange(value: string[]): void {
    this.filter.states = value;
    this.selectedStates = value; // Keep in sync
  }

  operationChange(value: string[]): void {
    this.filter.operations = value;
    this.selectedOperations = value; // Keep in sync
  }


  onSubmit(result): void {
    this.submitted = true;
    const configObj = {
      controllerId: this.schedulerIds.selected,
      account: this.authService.currentUserData,
      configurationType: 'CUSTOMIZATION',
      objectType: this.isHistory ? 'YADE_HISTORY' : 'YADE',
      name: result.name,
      shared: result.shared,
      id: result.id || 0,
      configurationItem: {}
    };
    let fromDate: any;
    let toDate: any;
    const obj: any = this.coreService.clone(result);
    delete obj.shared;
    delete obj.radio;
    if (result.radio != 'current') {
      if (result.from1) {
        fromDate = this.coreService.parseProcessExecuted(result.from1);
      }
      if (result.to1) {
        toDate = this.coreService.parseProcessExecuted(result.to1);
      }
    }

    if (fromDate) {
      obj.from1 = fromDate;
    } else {
      obj.from1 = '0d';
    }
    if (toDate) {
      obj.to1 = toDate;
    } else {
      obj.to1 = '0d';
    }
    if (obj.profiles && obj.profiles.length > 0) {
      obj.profiles = [];
      result.profiles.forEach((item) => {
        if (item.name) {
          obj.profiles.push(item.name);
        }
      })
    }
    if (obj.sourceFiles && obj.sourceFiles.length > 0) {
      obj.sourceFiles = [];
      result.sourceFiles.forEach((item) => {
        if (item.name) {
          obj.sourceFiles.push(item.name);
        }
      })
    }
    if (obj.targetFiles && obj.targetFiles.length > 0) {
      obj.targetFiles = [];
      result.targetFiles.forEach((item) => {
        if (item.name) {
          obj.targetFiles.push(item.name);
        }
      })
    }
    configObj.configurationItem = JSON.stringify(obj);
    this.coreService.post('configuration/save', configObj).subscribe({
      next: (res: any) => {
        this.submitted = false;
        if (result.id) {
          for (let i in this.allFilter) {
            if (this.allFilter[i].id === result.id) {
              this.allFilter[i] = configObj;
              break;
            }
          }
        } else {
          configObj.id = res.id;
          this.allFilter.push(configObj);
        }
        if (this.isSearch) {
          this.filter.name = '';
        } else {
          this.onCancel.emit(configObj);
        }
        this.cdr.markForCheck();
      }, error: () => { this.submitted = false; this.cdr.markForCheck(); }
    });
  }

  search(): void {
    this.onSearch.emit();
  }

  cancel(): void {
    this.onCancel.emit();
  }

  helpPage(): void{
    this.coreService.openHelpPage('advanced-filter');
  }
}

@Component({
  standalone: false,
  selector: 'app-single-file-transfer',
  templateUrl: './single-file-transfer.component.html',

})
export class SingleFileTransferComponent {
  controllerId: any;
  transferId: any;
  preferences: any = {};
  permission: any = {};
  fileTransfers: any = [];
  dateFormat: any;
  loading = false;
  widthArr = [];
  subscription1: Subscription;
  subscription2: Subscription;

  constructor(private authService: AuthService, public coreService: CoreService,
              private route: ActivatedRoute, private dataService: DataService, private cdr: ChangeDetectorRef) {
    this.subscription1 = dataService.eventAnnounced$.subscribe(res => {
      if (res) {
        this.refresh(res);
      }
    });
    this.subscription2 = dataService.refreshAnnounced$.subscribe(() => {
      this.init();
    });
  }

  ngOnInit(): void {
    this.transferId = this.route.snapshot.queryParamMap.get('id');
    this.controllerId = this.route.snapshot.queryParamMap.get('controllerId');
    this.init();
  }

  ngOnDestroy(): void {
    this.subscription1.unsubscribe();
    this.subscription2.unsubscribe();
  }

  getFileTransferById(transferId): void {
    const obj = {
      compact: false,
      transferId: transferId
    };
    this.coreService.post('yade/transfer', obj).subscribe({
      next: (result: any) => {
        this.fileTransfers = [result];
        this.loading = true;
        this.setHeaderWidth();
        this.cdr.markForCheck();
      }, error: () => { this.loading = true; this.cdr.markForCheck(); }
    });
  }

  getFiles(value): void {
    const self = this;
    value.widthArr = [];
    this.coreService.post('yade/files', {
      transferIds: [value.id],
      controllerId: this.controllerId
    }).subscribe((res: any) => {
      value.files = res.files;
      value.widthArr = this.coreService.calFileTransferRowWidth();
      setTimeout(() => {
        const dom = $('#fileTransferMainTable');
        dom.find('thead tr.main-header-row th').each(function (i) {
          $(this).css('width', self.widthArr[i] + 'px');
        });
      }, 0);
      this.cdr.markForCheck();
    });
  }

  showTransferFuc(value): void {
    value.show = true;
    this.getFiles(value);
  }

  private setHeaderWidth(): void {
    const self = this;
    setTimeout(() => {
      self.widthArr = [];
      const dom = $('#fileTransferMainTable');
      dom.find('thead tr.main-header-row th').each(function () {
        self.widthArr.push($(this).outerWidth());
      });
      self.cdr.markForCheck();
    }, 0);
  }

  private init(): void {
    if (sessionStorage['preferences']) {
      this.preferences = JSON.parse(sessionStorage['preferences']);
    }
    this.permission = JSON.parse(this.authService.permission) || {};
    this.getFileTransferById(this.transferId);
  }

  private refresh(args: { eventSnapshots: any[] }): void {
    if (args.eventSnapshots && args.eventSnapshots.length > 0) {
      for (let j = 0; j < args.eventSnapshots.length; j++) {
        if (args.eventSnapshots[j].eventType === 'FILETRANSFER') {
          this.getFileTransferById(this.transferId);
          break;
        }
      }
    }
  }
}

@Component({
  standalone: false,
  selector: 'app-file-transfer',
  templateUrl: './file-transfer.component.html',

})
export class FileTransferComponent {
  schedulerIds: any = {};
  preferences: any = {};
  permission: any = {};
  yadeFilters: any = {};
  searchFilter: any = {};
  savedFilter: any = {};
  selectedFiltered: any = {};
  filterList: any = [];
  fileTransfers: any = [];
  data = [];
  widthArr = [];
  dateFormat: any;
  temp_filter: any = {};
  searchKey: string;
  showFiles = false;
  isLoaded = false;
  loadConfig = false;
  showSearchPanel = false;
  reloadState = 'no';

  subscription1: Subscription;
  subscription2: Subscription;
  private pendingHTTPRequests$ = new Subject<void>();

  searchableProperties = ['controllerId', 'profile', 'start', 'end', '_operation', 'numOfFiles', 'workflowPath', 'orderId'];

    readonly dateFilterOptions: { date: string; text: string }[] = [
    {date: 'all',   text: 'filters.button.all'},
    {date: 'today', text: 'filters.button.today'},
    {date: '-1h',   text: 'filters.button.last1'},
    {date: '-12h',  text: 'filters.button.last12'},
    {date: '-24h',  text: 'filters.button.last24'},
    {date: '-7d',   text: 'filters.button.lastWeak'}
  ];

  constructor(private authService: AuthService, public coreService: CoreService, private saveService: SaveService, private fileTransferService: FileTransferService,
              private router: Router, private orderPipe: OrderPipe, private searchPipe: SearchPipe, private dataService: DataService, private modal: NzModalService,
              public viewContainerRef: ViewContainerRef, private cdr: ChangeDetectorRef, private translate: TranslateService, private excelService: ExcelService) {
    this.subscription1 = dataService.eventAnnounced$.subscribe(res => {
      if (res) {
        this.refresh(res);
      }
    });
    this.subscription2 = dataService.refreshAnnounced$.subscribe(() => {
      this.init();
    });
  }

  ngOnInit(): void {
    this.init();
  }

  get selectedDateLabel(): string {
    return this.dateFilterOptions.find(o => o.date === this.yadeFilters?.filter?.date)?.text || '';
  }

  ngOnDestroy(): void {
    this.subscription1.unsubscribe();
    this.subscription2.unsubscribe();
    this.pendingHTTPRequests$.next();
    this.pendingHTTPRequests$.complete();
  }

  sort(propertyName): void {
    this.yadeFilters.reverse = !this.yadeFilters.reverse;
    this.yadeFilters.filter.sortBy = propertyName;
    this.data = this.orderPipe.transform(this.data, this.yadeFilters.filter.sortBy, this.yadeFilters.reverse);
  }

  pageIndexChange($event: number): void {
    this.yadeFilters.currentPage = $event;
  }

  pageSizeChange($event: number): void {
    this.yadeFilters.entryPerPage = $event;
  }

  searchInResult(): void {
    this.fileTransfers = this.orderPipe.transform(this.fileTransfers, this.yadeFilters.filter.sortBy, this.yadeFilters.reverse);
    this.data = this.yadeFilters.searchText ? this.searchPipe.transform(this.fileTransfers, this.yadeFilters.searchText, this.searchableProperties) : this.fileTransfers;
    this.data = [...this.data];
    if (this.fileTransfers.length === 0) {
      this.yadeFilters.currentPage = 1;
    }
  }

  changeController(): void {
    this.load();
  }

  loadYadeFiles(type, value): void {
    this.showSearchPanel = false;
    if (type === 'DATE') {
      this.yadeFilters.filter.date = value;

    } else if (type === 'STATE') {
      this.yadeFilters.filter.states = value;
    }
    if (!this.yadeFilters.filter.date) {
      this.yadeFilters.filter.date = 'today';
    }
    if (!this.yadeFilters.filter.states) {
      this.yadeFilters.filter.states = 'ALL';
    }
    this.load();
  }

  load(): void {
    this.reloadState = 'no';
    if (this.selectedFiltered && !isEmpty(this.selectedFiltered)) {
      this.isCustomizationSelected(true);
    }
    let obj: any = {
      controllerId: this.yadeFilters.current == true ? '' : this.schedulerIds.selected,
      limit: parseInt(this.preferences.maxFileTransferRecords, 10) || 5000,
      compact: true
    };
    if (this.showFiles) {
      obj.compact = false;
    }
    if (this.selectedFiltered && !isEmpty(this.selectedFiltered)) {
      this.fileTransferService.getRequestForSearch(this.selectedFiltered, obj, this.preferences);
    } else {
      if (this.yadeFilters.filter.states && this.yadeFilters.filter.states != 'ALL') {
        obj.states = [];
        obj.states.push(this.yadeFilters.filter.states);
      }
      obj = this.setDateRange(obj);
    }
    obj.timeZone = this.preferences.zone;
    if ((obj.dateFrom && typeof obj.dateFrom.getMonth === 'function')) {
      obj.dateFrom = this.coreService.convertTimeToLocalTZ(this.preferences, obj.dateFrom)._d;
    }
    if ((obj.dateTo && typeof obj.dateTo.getMonth === 'function')) {
      obj.dateTo = this.coreService.convertTimeToLocalTZ(this.preferences, obj.dateTo)._d;
    }
    this.coreService.post('yade/transfers', obj).pipe(takeUntil(this.pendingHTTPRequests$)).subscribe({
      next: (res: any) => {
        this.isLoaded = true;
        this.fileTransfers = res.transfers || [];
        if (this.showFiles) {
          this.fileTransfers.forEach((transfer) => {
            transfer.show = true;
            this.getFiles(transfer);
          });
        }
        this.searchInResult();
        this.setHeaderWidth();
        this.cdr.markForCheck();
      }, error: () => { this.isLoaded = true; this.cdr.markForCheck(); }
    });
  }

  getTransfer(transfer): void {
    const obj = {
      transferId: transfer.id
    };
    this.coreService.post('yade/transfers', obj).subscribe((res: any) => {
      if (res.transfers && res.transfers.length > 0) {
        transfer.states = res.transfers[0].states;
        transfer.operations = res.transfers[0].operations;
        transfer.hasIntervention = res.transfers[0].hasIntervention;
        transfer.isIntervention = res.transfers[0].isIntervention;
        transfer.source = res.transfers[0].source;
        transfer.target = res.transfers[0].target;
        transfer.profile = res.transfers[0].profile;
        transfer.taskId = res.transfers[0].taskId;
      }
      this.cdr.markForCheck();
    });
  }

  getFiles(value): void {
    const self = this;
    value.widthArr = [];
    value.loading = true;
    this.coreService.post('yade/files', {
      transferIds: [value.id],
      controllerId: value.controllerId || this.schedulerIds.selected
    }).subscribe({
      next: (res: any) => {
        value.files = res.files;
        value.loading = false;
        value.widthArr = [...this.coreService.calFileTransferRowWidth()];
        setTimeout(() => {
          const dom = $('#fileTransferMainTable');
          dom.find('thead tr.main-header-row th').each(function (i) {
            $(this).css('width', self.widthArr[i] + 'px');
          });
        }, 0);
        this.cdr.markForCheck();
      }, error: () => { value.loading = false; this.cdr.markForCheck(); }
    });
  }


  showTransferFuc(value): void {
    value.show = true;
    if (!value.target) {
      const obj = {
        compact: false,
        transferId: value.id
      };
      this.coreService.post('yade/transfer', obj).subscribe((res: any) => {
        value = extend(value, res);
        this.cdr.markForCheck();
      });
    }
    this.getFiles(value);
  }

  search(): void {
    this.isLoaded = false;
    let filter: any = {
      controllerId: this.yadeFilters.current == true ? this.schedulerIds.selected : '',
      limit: parseInt(this.preferences.maxFileTransferRecords, 10) || 5000,
      compact: true
    };

    this.yadeFilters.filter.states = '';
    this.yadeFilters.filter.date = '';
    this.fileTransferService.getRequestForSearch(this.searchFilter, filter, this.preferences);
    this.coreService.post('yade/transfers', filter).subscribe({
      next: (res: any) => {
        this.isLoaded = true;
        this.fileTransfers = res.transfers;
        this.searchInResult();
        this.setHeaderWidth();
        this.cdr.markForCheck();
      }, error: () => { this.isLoaded = true; this.cdr.markForCheck(); }
    });
  }

  checkSharedFilters(): void {
    const obj = {
      controllerId: this.schedulerIds.selected,
      configurationType: 'CUSTOMIZATION',
      objectType: 'YADE',
      shared: true
    };
    this.coreService.post('configurations', obj).subscribe({
      next: (res: any) => {
        if (res.configurations && res.configurations.length > 0) {
          this.filterList = res.configurations;
        }
        this.getYadeCustomizations();
        this.cdr.markForCheck();
      }, error: () => {
        this.filterList = [];
        this.getYadeCustomizations();
        this.cdr.markForCheck();
      }
    });
  }

  getYadeCustomizations(): void {
    const obj = {
      controllerId: this.schedulerIds.selected,
      account: this.authService.currentUserData,
      configurationType: 'CUSTOMIZATION',
      objectType: 'YADE'
    };
    this.coreService.post('configurations', obj).subscribe({
      next: (res: any) => {
        if (this.filterList && this.filterList.length > 0) {
          if (res.configurations && res.configurations.length > 0) {
            this.filterList = this.filterList.concat(res.configurations);
          }
          const data = [];
          for (let i = 0; i < this.filterList.length; i++) {
            let flag = true;
            for (let j = 0; j < data.length; j++) {
              if (data[j].account == this.filterList[i].account && data[j].name == this.filterList[i].name) {
                flag = false;
              }
            }
            if (flag) {
              data.push(this.filterList[i]);
            }
          }
          this.filterList = data;
        } else {
          this.filterList = res.configurations;
        }
        if (this.savedFilter.selected) {
          let flag = true;
          this.filterList.forEach((value) => {
            if (value.id == this.savedFilter.selected) {
              flag = false;
              this.coreService.post('configuration', {
                controllerId: value.controllerId,
                id: value.id
              }).subscribe((conf: any) => {
                this.loadConfig = true;
                this.selectedFiltered = JSON.parse(conf.configuration.configurationItem);
                this.selectedFiltered.account = value.account;
                this.load();
                this.cdr.markForCheck();
              });
            }
          });
          if (flag) {
            this.savedFilter.selected = undefined;
            this.loadConfig = true;
            this.load();
          }
        } else {
          this.loadConfig = true;
          this.savedFilter.selected = undefined;
          this.load();
        }
        this.cdr.markForCheck();
      }, error: () => {
        this.loadConfig = true;
        this.savedFilter.selected = undefined;
        this.load();
        this.cdr.markForCheck();
      }
    });
  }

  expandDetails(): void {
    this.showFiles = true;
    this.yadeFilters.showFiles = true;
    this.data.forEach((value) => {
      this.showTransferFuc(value);
    });
  }

  collapseDetails(): void {
    this.showFiles = false;
    this.yadeFilters.showFiles = false;
    this.data.forEach((value) => {
      value.show = false;
    });
  }

  /* ------------- Advance search ------------------- */
  advancedSearch(): void {
    this.showSearchPanel = true;
    this.searchFilter = {
      radio: 'current',
      planned: 'today',
      fromDate: new Date(),
      fromTime: '00:00:00',
      toDate: new Date(),
      toTime: '23:59:59',
    };
  }

  cancel(): void {
    this.searchFilter = {};
    this.showSearchPanel = false;
    if (!this.yadeFilters.filter.states) {
      this.yadeFilters.filter.states = 'ALL';
    }
    if (!this.yadeFilters.filter.date) {
      this.yadeFilters.filter.date = 'today';
    }

    this.load();
  }

  /* ---- Customization Begin------ */
  createCustomization(): void {
    this.modal.create({
      nzTitle: undefined,
      nzAutofocus: null,
      nzContent: FilterModalComponent,
      nzClassName: 'lg',
      nzData: {
        permission: this.permission,
        allFilter: this.filterList,
        new: true
      },
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: false
    });
  }

  editFilters(): void {
    const modal = this.modal.create({
      nzTitle: undefined,
      nzAutofocus: null,
      nzContent: EditFilterModalComponent,
      nzData: {
        filterList: this.filterList,
        favorite: this.savedFilter.favorite,
        permission: this.permission,
        username: this.authService.currentUserData,
        action: this.action,
        self: this
      },
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: false
    });
    modal.afterClose.subscribe(obj => {
      if (obj) {
        if (obj.type === 'EDIT') {
          this.editFilter(obj);
        } else if (obj.type === 'COPY') {
          this.copyFilter(obj);
        }
      }
      this.cdr.markForCheck();
    });
  }

  action(type, obj, self): void {
    if (type === 'DELETE') {
      if (self.savedFilter.selected === obj.id) {
        self.savedFilter.selected = undefined;
        self.isCustomizationSelected(false);
        self.yadeFilters.selectedView = false;
        self.selectedFiltered = {};
        self.setDateRange(null);
        self.load();
      } else {
        if (self.filterList.length == 0) {
          self.isCustomizationSelected(false);
          self.savedFilter.selected = undefined;
          self.yadeFilters.selectedView = false;
          self.selectedFiltered = {};
        }
      }
      self.saveService.setYade(self.savedFilter);
      self.saveService.save();
    } else if (type === 'MAKEFAV') {
      self.savedFilter.favorite = obj.id;
      self.yadeFilters.selectedView = true;
      self.saveService.setYade(self.savedFilter);
      self.saveService.save();
      self.load();
    } else if (type === 'REMOVEFAV') {
      self.savedFilter.favorite = '';
      self.saveService.setYade(self.savedFilter);
      self.saveService.save();
    }
  }

  changeFilter(filter): void {
    if (filter) {
      this.savedFilter.selected = filter.id;
      this.yadeFilters.selectedView = true;
      this.coreService.post('configuration',
        {
          controllerId: filter.controllerId,
          id: filter.id
        }).subscribe((conf: any) => {
        this.selectedFiltered = JSON.parse(conf.configuration.configurationItem);
        this.selectedFiltered.account = filter.account;
        this.load();
        this.cdr.markForCheck();
      });
    } else {
      this.isCustomizationSelected(false);
      this.savedFilter.selected = filter;
      this.yadeFilters.selectedView = false;
      this.selectedFiltered = {};
      this.load();
    }

    this.saveService.setYade(this.savedFilter);
    this.saveService.save();
  }

  navToWorkflowTab(workflow): void {
    this.coreService.getConfigurationTab().inventory.expand_to = [];
    this.coreService.getConfigurationTab().inventory.selectedObj = {
      name: workflow.substring(workflow.lastIndexOf('/') + 1),
      path: workflow.substring(0, workflow.lastIndexOf('/')) || '/',
      type: 'WORKFLOW'
    };
    this.router.navigate(['/configuration/inventory']).then()
  }

  private setHeaderWidth(): void {
    const self = this;
    setTimeout(() => {
      self.widthArr = [];
      const dom = $('#fileTransferMainTable');
      dom.find('thead tr.main-header-row th').each(function () {
        self.widthArr.push($(this).outerWidth());
      });
      self.cdr.markForCheck();
    }, 0);
  }

  private init(): void {
    this.preferences = sessionStorage['preferences'] ? JSON.parse(sessionStorage['preferences']) : {};
    this.schedulerIds = this.authService.scheduleIds ? JSON.parse(this.authService.scheduleIds) : {};
    this.permission = this.authService.permission ? JSON.parse(this.authService.permission) : {};
    this.yadeFilters = this.coreService.getYadeTab();
    if (!(this.yadeFilters.current || this.yadeFilters.current === false)) {
      this.yadeFilters.current = this.preferences.currentController;
    }
    this.savedFilter = JSON.parse(this.saveService.yadeFilters) || {};
    this.dateFormat = this.coreService.getDateFormat(this.preferences.dateFormat);
    if (this.yadeFilters.showFiles != undefined) {
      this.showFiles = this.yadeFilters.showFiles;
    } else {
      this.showFiles = this.preferences.showFiles;
    }

    if (!this.yadeFilters.filter.states) {
      this.yadeFilters.filter.states = 'ALL';
    }

    if (!this.yadeFilters.filter.date) {
      this.yadeFilters.filter.date = 'today';
    }

    if (this.schedulerIds.selected && this.permission.joc && this.permission.joc.administration.customization.view) {
      this.checkSharedFilters();
    } else {
      this.loadConfig = true;
      this.load();
    }
  }

  private editFilter(filter): void {
    this.openFilterModal(filter, false);
  }

  private copyFilter(filter): void {
    this.openFilterModal(filter, true);
  }

  /* ---- End Customization ------ */

  private openFilterModal(filter, isCopy): void {
    let filterObj: any = {};
    this.coreService.post('configuration', {
      controllerId: filter.controllerId,
      id: filter.id
    }).subscribe((conf: any) => {
      filterObj = JSON.parse(conf.configuration.configurationItem);
      filterObj.shared = filter.shared;
      if (isCopy) {
        filterObj.name = this.coreService.checkCopyName(this.filterList, filter.name);
      } else {
        filterObj.id = filter.id;
      }
      const modal = this.modal.create({
        nzTitle: undefined,
        nzAutofocus: null,
        nzContent: FilterModalComponent,
        nzClassName: 'lg',
        nzData: {
          permission: this.permission,
          allFilter: this.filterList,
          filter: filterObj,
          edit: !isCopy
        },
        nzFooter: null,
        nzClosable: false,
        nzMaskClosable: false
      });
      this.cdr.markForCheck();
      modal.afterClose.subscribe(obj => {
        if (obj && this.savedFilter.selected && filterObj.id == this.savedFilter.selected) {
          this.changeFilter(filterObj);
        }
        this.cdr.markForCheck();
      });
    });
  }

  private refresh(args: { eventSnapshots: any[] }): void {
    if (args.eventSnapshots && args.eventSnapshots.length > 0) {
      for (let j = 0; j < args.eventSnapshots.length; j++) {
        if (args.eventSnapshots[j].objectType === 'FILETRANSFER') {
          this.load();
          break;
        }
      }
    }
  }

  private setDateRange(filter): any {
    if (this.yadeFilters.filter.date == 'all') {

    } else if (this.yadeFilters.filter.date == 'today') {
      filter.dateFrom = '0d';
      filter.dateTo = '0d';
    } else {
      filter.dateFrom = this.yadeFilters.filter.date;
    }
    return filter;
  }

  private isCustomizationSelected(flag): void {
    if (flag) {
      this.temp_filter.states = clone(this.yadeFilters.filter.states);
      this.temp_filter.date = clone(this.yadeFilters.filter.date);
      this.yadeFilters.filter.states = '';
      this.yadeFilters.filter.date = '';
    } else {
      if (this.temp_filter.states) {
        this.yadeFilters.filter.states = clone(this.temp_filter.states);
        this.yadeFilters.filter.date = clone(this.temp_filter.date);
      } else {
        this.yadeFilters.filter.states = 'ALL';
        this.yadeFilters.filter.date = 'today';
      }
    }
  }

  reload(): void {
    if (this.reloadState === 'no') {
      this.fileTransfers = [];
      this.data = [];
      this.reloadState = 'yes';
      this.isLoaded = true;
      this.pendingHTTPRequests$.next();
    } else if (this.reloadState === 'yes') {
      this.isLoaded = false;
      this.load();
    }
  }

  helpPage(): void{
    this.coreService.openHelpPage('history-file-transfers');
  }

  exportToExcel() {
    const modal = this.modal.create({
      nzTitle: undefined,
      nzContent: YadeExportOptionComponent,
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: false,
      nzAutofocus: null,
    });
    modal.afterClose.subscribe((result: string) => {
      if (!result) return;
      const source = result === 'withFiles'
        ? this.fileTransfers.filter((t: any) => t.numOfFiles > 0)
        : this.fileTransfers;
      this.excelService.exportAsExcelFile(this.exportToExcelYade(source), 'JS7-yade-history-report');
    });
  }

  private exportToExcelYade(transfers: any[] = this.fileTransfers): any {
    let controllerId = '', workflow = '', status = '', profileName = '',
      startTime = '', endTime = '', duration = '', operation = '', order = '', total = '', lastErrorMessage = '';
    let source = '', target = '', jump = '', host = '', account = '', port = '', protocol = '';
    let sourceFileName = '', sourceFilePath = '', targetFileName = '', targetFilePath = '', fileStatus = '', size = '', integrityHash = '';
    this.translate.get('common.label.controllerId').subscribe(translatedValue => {
      controllerId = translatedValue;
    });
    this.translate.get('fileTransfer.label.status').subscribe(translatedValue => {
      status = translatedValue;
    });
    this.translate.get('fileTransfer.label.profileName').subscribe(translatedValue => {
      profileName = translatedValue;
    });
    this.translate.get('fileTransfer.label.operation').subscribe(translatedValue => {
      operation = translatedValue;
    });
    this.translate.get('fileTransfer.label.workflow').subscribe(translatedValue => {
      workflow = translatedValue;
    });
    this.translate.get('fileTransfer.label.order').subscribe(translatedValue => {
      order = translatedValue;
    });
    this.translate.get('fileTransfer.label.total').subscribe(translatedValue => {
      total = translatedValue;
    });
    this.translate.get('fileTransfer.label.lastErrorMessage').subscribe(translatedValue => {
      lastErrorMessage = translatedValue;
    });
    this.translate.get('fileTransfer.label.startTime').subscribe(translatedValue => {
      startTime = translatedValue;
    });
    this.translate.get('fileTransfer.label.endTime').subscribe(translatedValue => {
      endTime = translatedValue;
    });
    this.translate.get('history.label.duration').subscribe(translatedValue => {
      duration = translatedValue;
    });
    this.translate.get('fileTransfer.label.source').subscribe(translatedValue => { source = translatedValue; });
    this.translate.get('fileTransfer.label.target').subscribe(translatedValue => { target = translatedValue; });
    this.translate.get('fileTransfer.label.jump').subscribe(translatedValue => { jump = translatedValue; });
    this.translate.get('fileTransfer.label.host').subscribe(translatedValue => { host = translatedValue; });
    this.translate.get('fileTransfer.label.account').subscribe(translatedValue => { account = translatedValue; });
    this.translate.get('fileTransfer.label.port').subscribe(translatedValue => { port = translatedValue; });
    this.translate.get('fileTransfer.label.protocol').subscribe(translatedValue => { protocol = translatedValue; });
    this.translate.get('fileTransfer.label.sourceFileName').subscribe(translatedValue => { sourceFileName = translatedValue; });
    this.translate.get('fileTransfer.label.sourceFilePath').subscribe(translatedValue => { sourceFilePath = translatedValue; });
    this.translate.get('fileTransfer.label.targetFileName').subscribe(translatedValue => { targetFileName = translatedValue; });
    this.translate.get('fileTransfer.label.targetFilePath').subscribe(translatedValue => { targetFilePath = translatedValue; });
    this.translate.get('fileTransfer.label.fileStatus').subscribe(translatedValue => { fileStatus = translatedValue; });
    this.translate.get('fileTransfer.label.size').subscribe(translatedValue => { size = translatedValue; });
    this.translate.get('fileTransfer.label.integrityHash').subscribe(translatedValue => { integrityHash = translatedValue; });

    const data = [];
    for (let i = 0; i < transfers.length; i++) {
      const transfer = transfers[i];
      const obj: any = {};
      if (!this.yadeFilters.current) {
        obj[controllerId] = transfer.controllerId;
      }
      this.translate.get(transfer.state._text).subscribe(translatedValue => {
        obj[status] = translatedValue;
      });
      obj[profileName] = transfer.profile;
      obj[operation] = transfer._operation;
      obj[workflow] = transfer.workflowPath;
      obj[order] = transfer.orderId;
      obj[total] = transfer.numOfFiles;
      obj[lastErrorMessage] = transfer.error ? transfer.error.message : '';
      obj[startTime] = this.coreService.stringToDate(this.preferences, transfer.start);
      obj[endTime] = this.coreService.stringToDate(this.preferences, transfer.end);
      obj[duration] = this.coreService.calDuration(transfer.start, transfer.end);

      if (transfer.show) {
        if (transfer.source) {
          obj[source + ': ' + host] = transfer.source.host;
          obj[source + ': ' + account] = transfer.source.account;
          obj[source + ': ' + port] = transfer.source.port;
          obj[source + ': ' + protocol] = transfer.source.protocol;
        }
        if (transfer.target) {
          obj[target + ': ' + host] = transfer.target.host;
          obj[target + ': ' + account] = transfer.target.account;
          obj[target + ': ' + port] = transfer.target.port;
          obj[target + ': ' + protocol] = transfer.target.protocol;
        }
        if (transfer.jump) {
          obj[jump + ': ' + host] = transfer.jump.host;
          obj[jump + ': ' + account] = transfer.jump.account;
          obj[jump + ': ' + port] = transfer.jump.port;
          obj[jump + ': ' + protocol] = transfer.jump.protocol;
        }
      }

      if (transfer.show && transfer.files && transfer.files.length > 0) {
        for (const file of transfer.files) {
          const fileObj: any = {...obj};
          fileObj[sourceFileName] = file.sourceName;
          fileObj[sourceFilePath] = file.sourcePath;
          fileObj[targetFileName] = file.targetName;
          fileObj[targetFilePath] = file.targetPath;
          if (file.state) {
            this.translate.get(file.state._text).subscribe(translatedValue => {
              fileObj[fileStatus] = translatedValue;
            });
          }
          fileObj[size] = file.size;
          fileObj[integrityHash] = file.integrityHash;
          if (file.error) {
            fileObj[lastErrorMessage] = file.error.message;
          }
          data.push(fileObj);
        }
      } else {
        data.push(obj);
      }
    }
    return data;
  }
}
