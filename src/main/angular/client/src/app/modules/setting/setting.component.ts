import { ChangeDetectorRef, Component, ElementRef, ViewChild} from '@angular/core';
import {TranslateService} from '@ngx-translate/core';
import {ToastrService} from 'ngx-toastr';
import {NzModalService} from 'ng-zorro-antd/modal';
import {CdkDragDrop, moveItemInArray} from "@angular/cdk/drag-drop";
import {saveAs} from 'file-saver';
import {NzMessageService} from 'ng-zorro-antd/message';
import {isEmpty} from 'underscore';
import * as SHA512 from 'crypto-js/sha512';
import {CoreService} from '../../services/core.service';
import {AuthService} from '../../components/guard';
import {DataService} from '../../services/data.service';
import {OrderPipe} from "../../pipes/core.pipe";
import {CommentModalComponent} from "../../components/comment-modal/comment.component";
import {FileUploaderComponent} from "../../components/file-uploader/file-uploader.component";
import {KioskService} from "../../services/kiosk.service";

type SettingPriority = 'critical' | 'frequent' | 'advanced' | 'common';
type SettingEntry = string | [string, SettingPriority];

const SETTING_GROUPS: { [section: string]: { [groupKey: string]: SettingEntry[] } } = {
  cleanup: {
    startTime: [
      ['time_zone', 'critical'], ['period', 'frequent'], ['period_begin', 'critical'],
      ['period_end', 'critical'], ['force_cleanup', 'frequent']
    ],
    databaseConnection: [
      ['batch_size', 'advanced'], ['max_pool_size', 'advanced']
    ],
    retentionPeriod: [
      ['order_history_age', 'frequent'], ['order_history_logs_age', 'frequent'],
      ['file_transfer_history_age', 'frequent'], ['audit_log_age', 'advanced'],
      ['daily_plan_history_age', 'advanced'], ['monitoring_history_age', 'advanced'],
      ['notification_history_age', 'advanced'], ['profile_age', 'advanced'],
      ['failed_login_history_age', 'advanced'], ['reporting_age', 'advanced'],
      ['approval_requests_age', 'advanced'], ['deployment_history_versions', 'advanced']
    ]
  },
  dailyplan: {
    dailyPlan: [
      ['time_zone', 'critical'], ['period_begin', 'critical'], ['start_time', 'critical'],
      ['days_ahead_plan', 'critical'], ['days_ahead_submit', 'critical'],
      ['submit_orders_individually', 'frequent'],
      ['age_of_plans_to_be_closed_automatically', 'frequent'],
      ['projections_month_before', 'frequent'], ['projections_month_ahead', 'frequent']
    ]
  },
  joc: {
    auditLog: [
      ['force_comments_for_audit_log', 'frequent'], ['comments_for_audit_log', 'advanced']],
    login: [['enable_remember_me', 'critical'], ['default_profile_account', 'advanced']],
    inventory: [
      ['allow_empty_arguments', 'advanced'], ['allow_undeclared_variables', 'advanced'],
      ['joc_reverse_proxy_url', 'advanced'], ['encoding', 'advanced'],
      ['copy_paste_suffix', 'advanced'], ['copy_paste_prefix', 'advanced'],
      ['restore_suffix', 'advanced'], ['restore_prefix', 'advanced'],
      ['import_suffix', 'advanced'], ['import_prefix', 'advanced'],['approval_requestor_role', 'advanced'],
      ['workflows_requiring_approval', 'advanced']
    ],
    view: [
      ['show_view_filetransfer', 'frequent'], ['show_view_dashboard', 'frequent'],
      ['show_view_dailyplan', 'frequent'], ['show_view_workflows', 'frequent'],
      ['show_view_resources', 'frequent'], ['show_view_history', 'frequent'],
      ['show_view_auditlog', 'frequent'], ['show_view_configuration', 'frequent'],
      ['show_view_monitor', 'frequent'], ['show_view_report', 'frequent'],
      ['display_folders_in_views', 'frequent']
    ],
    controller: [
      ['controller_connection_joc_password', 'advanced'],
      ['controller_connection_history_password', 'advanced']
    ],
    license: [['disable_warning_on_license_expiration', 'advanced']],
    log: [
      ['log_ext_directory', 'advanced'], ['log_ext_order_history', 'advanced'],
      ['log_ext_order', 'advanced'], ['log_ext_task', 'advanced'],
      ['log_maximum_display_size', 'advanced'], ['log_applicable_size', 'advanced'],
      ['log_maximum_size', 'advanced']
    ],
    tag: [
      ['num_of_tags_displayed_as_order_id', 'frequent'],
      ['num_of_workflow_tags_displayed', 'frequent']
    ],
    report: [['report_java_options', 'advanced']]
  },
  user: {
    user: [['welcome_got_it', 'advanced'], ['welcome_do_not_remind_me', 'advanced']]
  },
  git: {
    gitRepository: [
      ['git_hold_workflows', 'frequent'], ['git_hold_resource_locks', 'frequent'],
      ['git_hold_file_order_sources', 'frequent'], ['git_hold_notice_boards', 'frequent'],
      ['git_hold_script_includes', 'frequent'], ['git_hold_job_templates', 'frequent'],
      ['git_hold_job_resources', 'frequent'], ['git_hold_calendars', 'frequent'],
      ['git_hold_schedules', 'frequent']
    ]
  },
  lognotification: {
    logNotificationService: [
      ['log_server_active', 'advanced'], ['log_server_port', 'advanced'],
      ['log_server_max_messages_per_second', 'advanced']
    ]
  },
  identityService: {
    identityService: [
      ['idle_session_timeout', 'critical'], ['initial_password', 'critical'],
      ['minimum_password_length', 'critical']
    ]
  },
  kiosk: {
    kiosk: [
      ['kiosk_role', 'advanced'], ['view_dashboard_duration', 'advanced'],
      ['view_monitor_order_notification_duration', 'advanced'],
      ['view_monitor_system_notification_duration', 'advanced'],
      ['view_history_tasks_duration', 'advanced'], ['view_history_orders_duration', 'advanced']
    ]
  },
  certificates: {
    certificateExpiration: [
      ['ssl_certificate_expiration', 'advanced'], ['signing_certificate_expiration', 'advanced']
    ]
  }
};

// Derived maps — single source of truth is SETTING_GROUPS above
const SETTING_PRIORITY: { [key: string]: SettingPriority } = {};
const GROUP_KEY_MAP: { [section: string]: { [settingName: string]: string } } = {};
for (const section in SETTING_GROUPS) {
  GROUP_KEY_MAP[section] = {};
  for (const group in SETTING_GROUPS[section]) {
    for (const entry of SETTING_GROUPS[section][group]) {
      const name = Array.isArray(entry) ? entry[0] : entry;
      GROUP_KEY_MAP[section][name] = group;
      if (Array.isArray(entry)) {
        SETTING_PRIORITY[`${section}.${name}`] = entry[1];
      }
    }
  }
}

@Component({
  standalone: false,
  selector: 'app-setting',
  templateUrl: './setting.component.html',
  
})
export class SettingComponent {
  zones: any = {};
  permission: any = {};
  preferences: any = {};
  object: any = {};
  schedulerIds: any = {};
  orignalSetting: any = {};
  defaultGlobals: any = {};
  settings: any = {};
  auditLog: any = {};
  settingArr: any = [];
  loading: boolean;
  configId: number;
  searchText: string = '';
  priorityFilter: SettingPriority | '' = 'critical';
  changedFilter: boolean = false;
  @ViewChild('wfTagInputEl') wfTagInputEl?: ElementRef;
  workflowTags: string[] = [];
  wfTagInputVisible = false;
  wfTagInputValue = '';
  wfTagFilteredOptions: string[] = [];

  daysOptions = [
    {label: 'monday', value: 1},
    {label: 'tuesday', value: 2},
    {label: 'wednesday', value: 3},
    {label: 'thursday', value: 4},
    {label: 'friday', value: 5},
    {label: 'saturday', value: 6},
    {label: 'sunday', value: 7},
  ];

  constructor(public coreService: CoreService, private authService: AuthService, private modal: NzModalService, private message: NzMessageService,
              private translate: TranslateService, private toasterService: ToastrService, private dataService: DataService, private orderPipe: OrderPipe, private kioskService: KioskService, private cdr: ChangeDetectorRef) {
  }

  static checkTime(time): string {
    if (/^\d{1,2}:\d{2}?$/i.test(time)) {
      time = time + ':00';
    } else if (/^\d{1,2}:\d{2}(:)?$/i.test(time)) {
      time = time + '00';
    } else if (/^\d{1,2}?$/i.test(time)) {
      time = time + ':00:00';
    }
    if (time === '00:00') {
      time = '00:00:00';
    }
    return time;
  }

  static generateStoreObject(setting): any {
    const tempSetting: any = {};
    for (let prop in setting) {
      tempSetting[prop] = {
        ordering: setting[prop].ordering
      };
      for (let x in setting[prop]) {
        if (setting[prop][x].value || setting[prop][x].value === false || setting[prop][x].value === 0 || (setting[prop][x].type === 'PASSWORD' && setting[prop][x].value === '')) {
          tempSetting[prop][x] = {};
          if (x !== 'ordering') {
            tempSetting[prop][x].ordering = setting[prop][x].ordering;
            let value = setting[prop][x].value;
            if (setting[prop][x].type === 'WEEKDAYS') {
              if (setting[prop][x].value && Array.isArray(setting[prop][x].value)) {
                value = setting[prop][x].value.toString();
              }
            } else if (setting[prop][x].type === 'ARRAY') {
              if (setting[prop][x].value && Array.isArray(setting[prop][x].value)) {
                value = setting[prop][x].value.filter((item) => {
                  return item.name;
                });
                value = value.map((item) => item.name).join(';');
              }
            }
            if (setting[prop][x]?.children && Array.isArray(setting[prop][x]?.children)) {
              if (setting[prop][x].value !== undefined && setting[prop][x].value !== null) {
                tempSetting[prop][x].children = this.generateChildStoreObject(setting[prop][x]?.children);
              } else {
                tempSetting[prop][x].children = undefined;
              }
            }
            tempSetting[prop][x].value = value;
          } else {
            tempSetting[prop][x] = setting[prop].ordering;
          }
        }
      }
    }
    return tempSetting;
  }

static generateChildStoreObject(children): any {
  const childSettings: any = {};

  children.forEach(child => {
    const childSetting: any = {
      value: child.value?.value,
      ordering: child.ordering
    };

    if (child.children && Array.isArray(child.children)) {
      childSetting.children = this.generateChildStoreObject(child.children);
    }

    childSettings[child.name] = childSetting;
  });

  return childSettings;
}


  get isFilterActive(): boolean {
    return !!this.searchText.trim() || !!this.priorityFilter || this.changedFilter;
  }

  get filteredSectionCount(): number {
    return this.settingArr.filter((s: any) => !s._hidden).length;
  }

  applyFilter(): void {
    const term = this.searchText.trim().toLowerCase();
    const priority = this.priorityFilter;
    const changed = this.changedFilter;
    const isActive = !!term || !!priority || changed;

    for (const setting of this.settingArr) {
      if (!isActive) {
        setting._hidden = false;
        for (const group of setting.groups) {
          group._hidden = false;
          group._searchShowAdvanced = false;
          if (group.hasAdvanced) { group.showAdvanced = true; }
          for (const val of group.values) { val._hidden = false; }
        }
        continue;
      }

      const sectionLabel = this.translate.instant('settings.section.' + setting.name).toLowerCase();
      const sectionMatches = !term || sectionLabel.includes(term);
      let settingHasMatch = false;

      for (const group of setting.groups) {
        group._searchShowAdvanced = false;
        const groupLabel = group.key
          ? this.translate.instant('settings.' + setting.name + '.group.' + group.key).toLowerCase()
          : '';
        const groupMatches = !term || groupLabel.includes(term);
        let groupHasMatch = false;

        for (const val of group.values) {
          const priorityOk = !priority ||
            (priority === 'common'
              ? (val.priority === 'critical' || val.priority === 'frequent')
              : val.priority === priority);
          const changedOk = !changed || this.isChanged(val);
          let textOk = !term;
          if (term) {
            const label = this.translate.instant('settings.' + setting.name + '.label.' + val.name).toLowerCase();
            textOk = sectionMatches || groupMatches || label.includes(term) || val.name.toLowerCase().includes(term);
          }
          val._hidden = !(priorityOk && changedOk && textOk);
          if (!val._hidden) {
            groupHasMatch = true;
            settingHasMatch = true;
            if (val.priority === 'advanced') { group._searchShowAdvanced = true; }
          }
        }

        group._hidden = !groupHasMatch;
      }

      setting._hidden = !settingHasMatch;
      if (settingHasMatch) { setting.show = true; }
    }
  }

  searchChange(): void {
    this.priorityFilter = '';
    this.changedFilter = false;
    this.applyFilter();
  }

  togglePriority(p: SettingPriority): void {
    this.searchText = '';
    this.changedFilter = false;
    this.priorityFilter = this.priorityFilter === p ? '' : p;
    this.persistFilter();
    this.applyFilter();
  }

  toggleChanged(): void {
    this.searchText = '';
    this.priorityFilter = '';
    this.changedFilter = !this.changedFilter;
    this.persistFilter();
    this.applyFilter();
  }

  clearFilter(): void {
    this.searchText = '';
    this.priorityFilter = '';
    this.changedFilter = false;
    this.persistFilter();
    this.applyFilter();
  }

  isChanged(val: any): boolean {
    if (!val?.value) return false;
    if (val.value.type === 'PASSWORD') return false;
    const current = val.value.value;
    const def = val.value.default;
    if (current === undefined || current === null) return false;
    if (val.value.type === 'WEEKDAYS') {
      const currentStr = Array.isArray(current) ? [...current].map(Number).sort().join(',') : String(current);
      const defStr = def != null ? String(def).split(',').map(Number).sort().join(',') : '';
      return currentStr !== defStr;
    }
    if (val.value.type === 'ARRAY') {
      const currentStr = Array.isArray(current) ? current.map((i: any) => i.name || '').filter(Boolean).join(';') : String(current);
      const defArr = Array.isArray(def) ? def : (def ? String(def).split(';') : []);
      const defStr = defArr.filter(Boolean).join(';');
      return currentStr !== defStr;
    }
    return String(current) !== String(def ?? '');
  }

  getLabel(section: string, name: string): string {
    const raw = this.translate.instant('settings.' + section + '.label.' + name);
    return this.highlightMatch(raw);
  }

  highlightMatch(text: string): string {
    const safe = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const term = this.searchText.trim();
    if (!term) { return safe; }
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return safe.replace(new RegExp(`(${escaped})`, 'gi'), '<mark>$1</mark>');
  }

  ngOnInit(): void {
    this.schedulerIds = JSON.parse(this.authService.scheduleIds) || {};
    this.permission = JSON.parse(this.authService.permission) || {};
    if (sessionStorage['preferences']) {
      this.preferences = JSON.parse(sessionStorage['preferences']) || {};
    }
    if (sessionStorage['settingsFilter']) {
      const savedFilter = JSON.parse(sessionStorage['settingsFilter']);
      this.priorityFilter = savedFilter.priorityFilter;
      this.changedFilter = savedFilter.changedFilter;
    }
    this.coreService.getTimeZoneList((timezones) => {
      this.zones = timezones;
    });
    this.loadSetting();
  }

  private persistFilter(): void {
    sessionStorage['settingsFilter'] = JSON.stringify({priorityFilter: this.priorityFilter, changedFilter: this.changedFilter});
  }

  drop(event: CdkDragDrop<string[]>): void {
    this.settingArr = this.orderPipe.transform(this.settingArr, 'ordering', false);
    moveItemInArray(this.settingArr, event.previousIndex, event.currentIndex);
    for (let i = 0; i < this.settingArr.length; i++) {
      this.settingArr[i].ordering = i;
    }
    this.settingArr.forEach(item => {
      this.settings[item.name].ordering = item.ordering;
    });
    const tempSetting = this.coreService.clone(this.settings);
    this.savePreferences(SettingComponent.generateStoreObject(tempSetting), false)
  }

  checkSemicolon(e, data): boolean {
    if (e && e.key === ';' && data.name === 'comments_for_audit_log') { // disallow semicolon
      e.preventDefault();
      e.stopPropagation();
      return false;
    }
    return true;
  }

  changeConfiguration(form, value, isJoc, isKiosk?): void {
    const tempSetting = this.coreService.clone(this.settings);

    if (form && form.invalid) {
      let msg = 'Oops';
      this.translate.get('common.message.notValidInput').subscribe(translatedValue => {
        msg = translatedValue;
      });
      this.toasterService.error(msg);
      return;
    }

    if (value?.value?.type === 'TIME') {
      value.value.value = SettingComponent.checkTime(value.value.value);
    }

    if (value?.name === 'force_comments_for_audit_log') {
      sessionStorage['$SOS$FORCELOGING'] = value.value.value;
    }

    if (value?.name === 'time_zone') {
      sessionStorage.setItem('$SOS$DAILYPLANTIMEZONE', value.value.value);
    }

    if (value?.children && value.children.length > 0) {
      this.updateChildValues(tempSetting, value);
    }
    this.savePreferences(SettingComponent.generateStoreObject(tempSetting), isJoc, isKiosk);

  }

  updateChildValues(tempSetting: any, parentValue: any): void {
    if (parentValue?.children && Array.isArray(parentValue.children)) {
      parentValue.children.forEach(child => {
        // Traverse to find the correct place in tempSetting
        const tempChildSetting = this.getSettingValue(tempSetting, child.name);
        if (tempChildSetting) {
          tempChildSetting.value = child.value.value;
        }
      });
    }
  }

  getSettingValue(settings: any, name: string): any {
    if (settings[name]) {
      return settings[name];
    }

    for (const key in settings) {
      if (settings[key]?.children) {
        const childSetting = this.getSettingValue(settings[key].children, name);
        if (childSetting) {
          return childSetting;
        }
      }
    }

    return null;
  }

  openEditField(val): void {
    val.value.edit = true;
    if (val.value.type === 'ARRAY') {
      if (!val.value.value) {
        val.value.value = [{name: ''}];
      }
    } else if (val.value.type === 'PASSWORD') {
      val.value.value = '';
    }
  }

  addEditToValue(val): void{
    val.value.edit = true;
    return;
  }

  addValInArr(val): void {
    if (val.value.value.length === 0 || val.value.value[val.value.value.length - 1].name) {
      val.value.value.push({name: ''});
    }
  }

  removeValInArr(val: any, index: number): void {
    val.value.value.splice(index, 1);
    const tempSetting = this.coreService.clone(this.settings);
    this.savePreferences(SettingComponent.generateStoreObject(tempSetting), true)
  }

  wfTagShowInput(val: any): void {
    const openInput = () => {
      this.wfTagInputVisible = true;
      this.wfTagInputValue = '';
      const selected: string[] = (val.value.value || []).map((i: any) => i.name);
      this.wfTagFilteredOptions = this.workflowTags.filter(p => !selected.includes(p));
      setTimeout(() => { this.wfTagInputEl?.nativeElement.focus(); }, 10);
    };
    if (this.workflowTags.length === 0) {
      this.coreService.post('tags', {}).subscribe({
        next: (res: any) => {
          this.workflowTags = res.tags || [];
          openInput();
        }
      });
    } else {
      openInput();
    }
  }

  wfTagOnChangeTags(value: string): void {
    this.wfTagFilteredOptions = this.workflowTags.filter(p =>
      p.toLowerCase().includes((value || '').toLowerCase())
    );
  }

  wfTagHandleInputConfirm(val: any): void {
    const v = (this.wfTagInputValue || '').trim();
    if (v && this.workflowTags.includes(v) && !val.value.value.some((i: any) => i.name === v)) {
      val.value.value.push({name: v});
      const tempSetting = this.coreService.clone(this.settings);
      this.savePreferences(SettingComponent.generateStoreObject(tempSetting), true);
    }
    this.wfTagInputVisible = false;
    this.wfTagInputValue = '';
  }

  wfTagHandleClose(val: any, tag: string): void {
    val.value.value = val.value.value.filter((i: any) => i.name !== tag);
    if (tag && !this.wfTagFilteredOptions.includes(tag)) {
      this.wfTagFilteredOptions = [...this.wfTagFilteredOptions, tag].sort();
    }
    const tempSetting = this.coreService.clone(this.settings);
    this.savePreferences(SettingComponent.generateStoreObject(tempSetting), true);
  }

  removeValue(val: any, isJoc: any): void {
    val.value.edit = false;
    val.value.value = undefined;
    if (val?.name === 'time_zone') {
      sessionStorage.setItem('$SOS$DAILYPLANTIMEZONE', val.value.default);
    }
    this.changeConfiguration(null, null, isJoc);
  }

  importSetting(): void {
    const modal = this.modal.create({
      nzTitle: undefined,
      nzContent: FileUploaderComponent,
      nzData: {
        type: 'SETTING'
      },
      nzClassName: 'lg',
      nzFooter: null,
      nzClosable: false,
      nzAutofocus: null,
      nzMaskClosable: false
    });
    modal.afterClose.subscribe(result => {
      if (result) {
        this.settings = result;
        this.changeConfiguration(null, null, null);
        this.loadSetting();
      }
      this.cdr.markForCheck();
    });
  }

  exportSetting(): void {
    const name = 'global-setting.json';
    const fileType = 'application/octet-stream';
    let data = SettingComponent.generateStoreObject(this.settings);
    data = JSON.stringify(data, undefined, 2);
    const blob = new Blob([data], {type: fileType});
    saveAs(blob, name);
  }

  private loadSetting(): void {
    if (this.authService.currentUserData && this.schedulerIds.selected) {
      const configObj = {
        controllerId: this.schedulerIds.selected,
        account: this.authService.currentUserData,
        configurationType: 'GLOBALS'
      };
      this.coreService.post('configurations', configObj).subscribe({
        next: (res: any) => {
          this.defaultGlobals = res.defaultGlobals;
          if (res.configurations[0]) {
            this.configId = res.configurations[0].id || 0;
            this.orignalSetting = JSON.parse(res.configurations[0].configurationItem);

            this.settings = JSON.parse(res.configurations[0].configurationItem);
            this.mergeData(this.defaultGlobals);
            this.loading = true;
          } else {
            this.settings = {};
            this.mergeData(this.defaultGlobals);
            this.changeConfiguration(null, null, null);
            this.loading = true;

          }
          this.cdr.markForCheck();
        }, error: () => {
          this.loading = true;
          this.cdr.markForCheck();
        }
      });
    } else {
      this.loading = true;
    }
  }

  private mergeData(defaultGlobals: any): void {
    for (let prop in defaultGlobals) {
      let isExist = false;
      for (let setProp in this.settings) {
        if (setProp === prop) {
          if (this.settings[setProp].ordering > -1) {
          } else {
            this.settings[setProp].ordering = this.defaultGlobals[setProp].ordering;
          }
          isExist = true;

          for (let x in defaultGlobals[prop]) {
            let flag = true;
            if (!isEmpty(this.settings[setProp])) {
              for (let i in this.settings[setProp]) {
                if (x === i) {
                  flag = false;
                  if (defaultGlobals[prop][i] && defaultGlobals[prop][i].type) {
                    this.settings[setProp][i].ordering = defaultGlobals[prop][i].ordering;
                    this.settings[setProp][i].type = defaultGlobals[prop][i].type;
                    this.settings[setProp][i].default = defaultGlobals[prop][i].default;
                    if (defaultGlobals[prop][i].values) {
                      this.settings[setProp][i].values = defaultGlobals[prop][i].values;
                    }

                    if (defaultGlobals[prop][i].children) {
                      if (Array.isArray(this.settings[setProp][i].children)) {
                        this.settings[setProp][i].children = this.convertChildrenArrayToObject(this.settings[setProp][i].children);
                      }

                      if (!this.settings[setProp][i].children) {
                        this.settings[setProp][i].children = {};
                      }

                      this.mergeChildProperties(defaultGlobals[prop][i].children, this.settings[setProp][i].children);
                    }

                    break;
                  }
                } else if (!defaultGlobals[prop][i] && this.settings[prop][i] && i !== 'ordering') {
                  delete this.settings[prop][i];
                }
              }
            }
            if (flag) {
              this.settings[setProp][x] = defaultGlobals[prop][x];
            }
          }
          break;
        }
      }
      if (!isExist) {
        this.settings[prop] = defaultGlobals[prop];
      }
    }

    const temp = this.coreService.clone(this.settingArr);
    this.settingArr = [];
    for (let prop in this.settings) {
      const obj: any = {
        name: prop,
        ordering: this.settings[prop].ordering,
        value: []
      };

      obj.value = Object.entries(this.settings[prop]).map(([k, v]) => {
        const _v: any = v;
        if (k === 'ordering') {
          return { name: k, value: null };
        }
        if (_v.type === 'WEEKDAYS' && _v.value) {
          _v.value = _v.value.split(',').map(Number);
        }
        if (_v.type === 'ARRAY') {
          if (typeof _v.default === 'string') {
            _v.default = _v.default.split(';');
          }
          if (_v.value) {
            let arr = _v.value.split(';');
            _v.value = [];
            for (let i = 0; i < arr.length; i++) {
              _v.value.push({ name: arr[i] });
            }
          }
        }

        if (_v.children) {
          _v.children = this.mapChildProperties(_v.children);
        }

        return { name: k, value: _v, ordering: _v.ordering };
      });

      if (temp.length > 0) {
        for (let x = 0; x < temp.length; x++) {
          if (temp[x].name === obj.name) {
            obj.show = temp[x].show;
            temp.slice(x, 1);
            break;
          }
        }
      }

      // Sort values by ordering, assign group, then build grouped structure
      obj.value.sort((a: any, b: any) => (a.ordering || 0) - (b.ordering || 0));
      obj.value.forEach((val: any) => {
        if (!val.value) { return; }
        val.group = GROUP_KEY_MAP[prop]?.[val.name] || '';
        val.priority = SETTING_PRIORITY[`${prop}.${val.name}`] || null;
      });
      const groupsMap = new Map<string, any[]>();
      const groupOrder: string[] = [];
      obj.value.forEach((val: any) => {
        if (!val.value) { return; }
        const gk = val.group || '';
        if (!groupsMap.has(gk)) { groupsMap.set(gk, []); groupOrder.push(gk); }
        groupsMap.get(gk)!.push(val);
      });
      const priorityRank = (p: string | null) => p === 'critical' ? 0 : p === 'frequent' ? 1 : p === 'advanced' ? 2 : 3;
      obj.groups = groupOrder.map((gk: string) => {
        const vals = groupsMap.get(gk)!;
        const topPriority = vals.reduce((best: any, v: any) =>
          priorityRank(v.priority) < priorityRank(best) ? v.priority : best, null as any);
        const hasAdvanced = vals.some((v: any) => v.priority === 'advanced');
        return { key: gk, values: vals, priority: topPriority, hasAdvanced, showAdvanced: false };
      });

      this.settingArr.push(obj);
    }
    this.settingArr = this.orderPipe.transform(this.settingArr, 'ordering', false);
    this.applyFilter();
  }
  private mergeChildProperties(defaultChildren: any, existingChildren: any): void {
    // Convert existing children from an array to an object if needed
    if (Array.isArray(existingChildren)) {
      const tempChildren = {};
      existingChildren.forEach(child => {
        tempChildren[child.name] = child;
      });
      existingChildren = tempChildren;
    }

    for (let childKey in defaultChildren) {
      if (!existingChildren[childKey]) {
        existingChildren[childKey] = { ...defaultChildren[childKey] };
      } else {
        existingChildren[childKey].ordering = defaultChildren[childKey].ordering;
        existingChildren[childKey].type = defaultChildren[childKey].type;
        existingChildren[childKey].default = defaultChildren[childKey].default;

        existingChildren[childKey].value = existingChildren[childKey].value || defaultChildren[childKey].default;

        if (defaultChildren[childKey].children) {
          if (!existingChildren[childKey].children) {
            existingChildren[childKey].children = {};
          }
          this.mergeChildProperties(defaultChildren[childKey].children, existingChildren[childKey].children);
        }
      }
    }
  }
  private convertChildrenArrayToObject(childrenArray: any[]): any {
    const childrenObject = {};
    childrenArray.forEach(child => {
      childrenObject[child.name] = child;
    });
    return childrenObject;
  }

  private mapChildProperties(children: any): any[] {
    return Object.entries(children)
      .filter(([childKey, _]) => !Number.isInteger(Number(childKey)))
      .map(([childKey, childValue]) => {
        const _childValue: any = childValue;

        if (_childValue && _childValue.type) {
          if (_childValue.type === 'ARRAY') {
            if (typeof _childValue.default === 'string') {
              _childValue.default = _childValue.default.split(';');
            }
            if (_childValue.value && typeof _childValue.value === 'string') {
              let arr = _childValue.value.split(';');
              _childValue.value = arr.map((item: string) => ({ name: item }));
            }
          }

          if (_childValue.children && Object.keys(_childValue.children).length > 0) {
            _childValue.children = this.mapChildProperties(_childValue.children);
          }

          return {
            name: childKey,
            value: {
              ..._childValue,
              value: _childValue.value || _childValue.default
            },
            ordering: _childValue.ordering
          };
        }

        return null;
      })
      .filter(child => child !== null);
  }


  showHashValue(data: any): void {
    let pswd = data.value.default;
    if (data.value.value !== undefined && data.value.value !== null) {
      pswd = data.value.value;
    }
    const hashValue = SHA512(pswd).toString();
    data.value.hash = data.value.value === '' ? 'plan:' : 'sha512:' + hashValue.toUpperCase();
  }

  showCopyMessage(): void {
    this.coreService.showCopyMessage(this.message)
  }

  private savePreferences(tempSetting: any, isJoc: any, isKiosk?): void {
    if (this.permission.joc.administration.settings.manage) {
      if ((this.preferences.auditLog || sessionStorage['$SOS$FORCELOGING'] == 'true') && !this.auditLog.comment) {
        let comments = {
          radio: 'predefined',
          type: 'Settings',
          operation: 'Store'
        };
        const modal = this.modal.create({
          nzTitle: undefined,
          nzContent: CommentModalComponent,
          nzClassName: 'lg',
          nzData: {
            comments
          },
          nzFooter: null,
          nzAutofocus: null,
          nzClosable: false,
          nzMaskClosable: false
        });
        modal.afterClose.subscribe(result => {
          if (result) {
            if (result.isChecked) {
              this.auditLog = result;
            }
            this._savePreferences(tempSetting, isJoc, result);
          } else {
            this.settings = this.coreService.clone(this.orignalSetting);
            this.mergeData(this.defaultGlobals);
          }
          this.cdr.markForCheck();
        });
      } else {
        this._savePreferences(tempSetting, isJoc, this.auditLog, isKiosk);
      }
    }
  }

  private _savePreferences(tempSetting: any, isJoc: any, auditLog: any, isKiosk?): void {
    if (this.schedulerIds.selected) {
      this.coreService.post('configuration/save', {
        controllerId: this.schedulerIds.selected,
        account: this.authService.currentUserData,
        id: this.configId || 0,
        configurationType: 'GLOBALS',
        auditLog,
        configurationItem: JSON.stringify(tempSetting)
      }).subscribe(() => {
        this.orignalSetting = tempSetting;
        if (isJoc || isKiosk) {
          this.getProperties(isKiosk);
        }
        this.cdr.markForCheck();
      });
    }
  }

  private getProperties(isKiosk): void {
    this.coreService.post('joc/properties', {}).subscribe((result: any) => {
      this.coreService.setProperties(result, isKiosk);
      this.dataService.isProfileReload.next(true);
      this.cdr.markForCheck();
    });
  }

  helpPage(key): void{
    let param: string;
    switch (key) {
      case 'dailyplan':
        param = 'settings-daily-plan';
        break;
      case 'cleanup':
        param = 'settings-cleanup';
        break;
        case 'identityService':
        param = 'settings-identity-service';
        break;
        case 'joc':
        param = 'settings-joc';
        break;
        case 'user':
        param = 'settings-user';
        break;
        case 'lognotification':
        param = 'settings-log-notification';
        break;
        case 'git':
        param = 'settings-git';
        break;
        case 'kiosk':
        param = 'settings-kiosk';
        break;
      default:
        param = 'settings';
    }
    this.coreService.openHelpPage(param);
  }
}

