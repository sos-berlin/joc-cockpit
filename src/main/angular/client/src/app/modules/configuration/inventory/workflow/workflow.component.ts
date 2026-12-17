import {
  ChangeDetectorRef,
  Component,
  Directive,
  ElementRef,
  EventEmitter,
  forwardRef,
  HostListener,
  inject,
  Input,
  Output,
  SimpleChanges,
  ViewChild
} from '@angular/core';
import {NZ_MODAL_DATA, NzModalRef, NzModalService} from 'ng-zorro-antd/modal';
import {TranslateService} from '@ngx-translate/core';
import {NzContextMenuService, NzDropdownMenuComponent} from 'ng-zorro-antd/dropdown';
import {Subscription} from 'rxjs';
import {NzMessageService} from "ng-zorro-antd/message";
import {clone, extend, isArray, isEmpty, isEqual, isNaN} from 'underscore';
import {saveAs} from 'file-saver';
import {ToastrService} from 'ngx-toastr';
import {Router} from '@angular/router';
import {AbstractControl, NG_VALIDATORS, NgForm, NgModel, Validator} from '@angular/forms';
import {CdkDragDrop, DragDrop, moveItemInArray} from '@angular/cdk/drag-drop';
import {Overlay, OverlayPositionBuilder, OverlayRef} from '@angular/cdk/overlay';
import {ComponentPortal} from '@angular/cdk/portal';
import {DomSanitizer} from '@angular/platform-browser';
import {RichTooltipRegistry, mdToHtml} from '../../../../directives/rich-tooltip.directive';
import {RichTooltipContentComponent} from '../../../../components/rich-tooltip/rich-tooltip-content.component';
import {WorkflowService} from '../../../../services/workflow.service';
import {BlockScopeRenderer} from '../../../../services/block-scope.renderer';
import {applySessionOrientation, COLLAPSED_SEGMENT_HEIGHT, COLLAPSED_SEGMENT_LEAD, flowDirection, getWorkflowLayoutMode, setSessionFlowDirection, setWorkflowLayoutMode, WorkflowLayoutMode} from '../../../../services/block-shift.layout';
import {DataService} from '../../../../services/data.service';
import {CoreService} from '../../../../services/core.service';
import {ValueEditorComponent} from '../../../../components/value-editor/value.component';
import {CommentModalComponent} from '../../../../components/comment-modal/comment.component';
import {InventoryObject} from '../../../../models/enums';
import {JobWizardComponent} from '../job-wizard/job-wizard.component';
import {InventoryService} from '../inventory.service';
import {
  CreateObjectModalComponent,
  CreateTagModalComponent,
  EncryptArgumentModalComponent
} from "../inventory.component";
import {UpdateJobTemplatesComponent} from "../job-template/job-template.component";
import {CalendarService} from "../../../../services/calendar.service";
import {FileUploaderComponent} from "../../../../components/file-uploader/file-uploader.component";
import {ConfirmModalComponent} from 'src/app/components/comfirm-modal/confirm.component';
import {NoteComponent} from "../../../../components/notes/note.component";
import {OrderPipe} from 'src/app/pipes/core.pipe';
import {AuthService} from 'src/app/components/guard/auth.service';

// Mx-Graph Objects
declare const mxEditor: any;
declare const mxUtils: any;
declare const mxEvent: any;
declare const mxClient: any;
declare const mxEdgeHandler: any;
declare const mxRectangleShape: any;
declare const mxAutoSaveManager: any;
declare const mxGraphHandler: any;
declare const mxCellAttributeChange: any;
declare const mxGraph: any;
declare const mxImage: any;
declare const mxRubberband: any;
declare const mxOutline: any;
declare const mxDragSource: any;
declare const mxConstants: any;
declare const mxRectangle: any;
declare const mxPoint: any;
declare const mxUndoManager: any;
declare const mxEventObject: any;
declare const mxToolbar: any;
declare const mxCellHighlight: any;
declare const mxImageShape: any;
declare const mxRhombus: any;
declare const mxLabel: any;
declare const mxKeyHandler: any;
declare const mxCellOverlay: any;
declare const $: any;

@Directive({
  standalone: false,
  selector: '[appValidateDuration]',
  providers: [
    {provide: NG_VALIDATORS, useExisting: forwardRef(() => DurationValidator), multi: true}
  ]
})
export class DurationValidator implements Validator {
  validate(c: AbstractControl): { [key: string]: any } {
    let v = c.value;
    if (v != null) {
      if (v == '') {
        return null;
      }

      // Regular expression to match the duration format
      const durationRegex = /^((1+)w[ ]?)?((\d+)d[ ]?)?((\d+)h[ ]?)?((\d+)m[ ]?)?((\d+)s[ ]?)?\s*$/;

      // Check if input matches the duration format
      if (durationRegex.test(v)) {
        // Extract hours, minutes, and seconds from the input
        const matches = v.match(durationRegex);
        const weeks = matches[2] ? parseInt(matches[2]) : 0;
        const days = matches[4] ? parseInt(matches[4]) : 0;
        const hours = matches[6] ? parseInt(matches[6]) : 0;
        const minutes = matches[8] ? parseInt(matches[8]) : 0;
        const seconds = matches[10] ? parseInt(matches[10]) : 0;

        // Calculate the total duration in seconds
        const totalSeconds = weeks * 7 * 24 * 3600 + days * 24 * 3600 + hours * 3600 + minutes * 60 + seconds;

        // Check if the duration exceeds 24 hours (86400 seconds)
        if (totalSeconds > 86400) {
          return {invalidDuration: true, message: 'Duration cannot exceed 24 hours.'};
        }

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

@Directive({
  standalone: false,
  selector: '[appValidateDurationChange]',
  providers: [
    {provide: NG_VALIDATORS, useExisting: forwardRef(() => DurationValidatorChange), multi: true}
  ]
})
export class DurationValidatorChange implements Validator {

  // Regex to match duration format with optional weeks, days, hours, minutes, and seconds
  regex = /^((\d+)w[ ]?)?((\d+)d[ ]?)?((\d+)h[ ]?)?((\d+)m[ ]?)?((\d+)s[ ]?)?\s*$/;

  isEnter = false;
  isBackslash = false;

  @HostListener('keydown', ['$event'])
  onKeyPress(event): void {
    if (event.key === 'Enter' || event.which === 13) {
      this.isEnter = true;
      event.stopPropagation();
      event.preventDefault();
    }
    if (event.key === 'Backspace' || event.which === 8) {
      this.isBackslash = true;
    }
  }

  @HostListener('input', ['$event.target'])
  onInputChange(target): void {
    const lastChar = target.value.slice(-1);
    if (this.isEnter || this.isBackslash) {
      this.isEnter = false;
      this.isBackslash = false;
      return;
    } else {
      if (target.value) {
        if (target.value.length === 2 && /^([0-2][0-9])?$/i.test(target.value)) {
          if (parseInt(target.value) <= 24) {
            target.value += ':';
          }
        } else if (target.value.length === 5 && /^([0-2][0-9]):([0-5][0-9])?$/i.test(target.value)) {
          target.value += ':';
        }

        if (lastChar.match(/[hmsdwyM]/i)) {
          const stripped = target.value.replace(/:/g, '');
          if (stripped !== target.value) {
            target.value = stripped;
            target.dispatchEvent(new Event('input', {bubbles: true}));
          }
        }
      }
    }
  }

  validate(c: AbstractControl): { [key: string]: any } | null {
    const v = c.value;
    if (v) {
      const matches = this.regex.exec(v);
      if (matches) {
        return null;
      }

      if (
        /^\s*$/i.test(v) ||
        /^(?:[01]\d|2[0-3]):(?:[0-5]\d):(?:[0-5]\d)\s*$/.test(v) ||
        /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]\s*$/i.test(v) ||
        v === '24:00' ||
        v === '24:00:00' ||
        /^\s*\d+\s*$/i.test(v) ||
        this.regex.test(v)
      ) {
        return null;
      }
    } else {
      return null;
    }

    return {
      invalidDuration: true,
      message: 'Invalid duration format.'
    };
  }
}

@Directive({
  standalone: false,
  selector: '[appValidateOffset]',
  providers: [
    {provide: NG_VALIDATORS, useExisting: forwardRef(() => OffsetValidator), multi: true}
  ]
})
export class OffsetValidator implements Validator {
  validate(c: AbstractControl): { [key: string]: any } {
    let v = c.value;
    if (v != null) {
      if (v == '') {
        return null;
      }
      if (/^\s*(?:(?:1?\d|2[0-3])h\s*)?(?:[1-5]?\dm\s*)?(?:[1-5]?\ds)?\s*$/.test(v) ||
        /^([01][0-9]|2[0-3]):?([0-5][0-9]):?([0-5][0-9])\s*$/i.test(v) || /^[0]+\s*$/i.test(v) ||
        /^((\d+)h[ ]?)?((\d+)m[ ]?)?((\d+)s[ ]?)?\s*$/.test(v)
      ) {
        return null;
      } else if (/,?$/.test(v)) {
        const arr = v.split(',');
        let flag = true;
        if (arr.length > 0) {
          arr.forEach(val => {
            if (!val) {
              flag = false;
              return;
            } else {
              if (!(/^\s*(?:(?:1?\d|2[0-3])h\s*)?(?:[1-5]?\dm\s*)?(?:[1-5]?\ds)?\s*$/.test(val) ||
                /^([01][0-9]|2[0-3]):?([0-5][0-9]):?([0-5][0-9])\s*$/i.test(val) || /^[0]+\s*$/i.test(val) ||
                /^((\d+)h[ ]?)?((\d+)m[ ]?)?((\d+)s[ ]?)?\s*$/.test(val))) {
                flag = false;
              }
            }
          });
        }
        return flag ? null : {
          invalidOffset: true
        };
      }
    } else {
      return null;
    }
    return {
      invalidOffset: true
    };
  }
}

@Component({
  standalone: false,
  selector: 'app-notice-board-editor-modal',
  templateUrl: './notice-board-editor-dialog.html'
})
export class NoticeBoardEditorComponent {
  readonly modalData: any = inject(NZ_MODAL_DATA);
  boardTree: any = [];
  data: any;
  object: any = {};
  obj = {
    data: ''
  };
  showToken = /\w/;
  isTreeShow = false;

  @ViewChild('codeEditor', {static: false}) cm;

  constructor(public activeModal: NzModalRef) {
  }

  ngOnInit(): void {
    this.boardTree = this.modalData.boardTree || [];
    this.data = this.modalData.data;
    this.object = this.modalData.object || {};
  }

  ngAfterViewInit(): void {
    const self = this;
    this.isTreeShow = false;
    setTimeout(() => {
      if (this.cm && this.cm.codeEditor) {
        setTimeout(() => {
          let arr = this.data?.split('\n') || [];
          const doc = this.cm.codeEditor.getDoc();
          const cursor = doc.getCursor();
          doc.replaceRange(this.data || '', cursor);
          cursor.line = arr.length > 0 ? arr.length - 1 : 0;
          cursor.ch = arr.length > 0 ? arr[arr.length - 1]?.length + 1 : 0;
          this.cm.codeEditor.focus();
          doc.setCursor(cursor);
        }, 400);

        this.cm.codeEditor.setOption("extraKeys", {
          "Shift-Ctrl-Space": "autocomplete",
          "Tab": (cm) => {
            let spaces = '';
            let tabSize = parseInt(self.modalData.tabSize || 4);
            for (let i = 0; i < tabSize; i++) {
              spaces += ' ';
            }
            cm.replaceSelection(spaces);
          },
          "Ctrl-Space": function (editor) {
            const cursor = editor.getCursor();
            self.isTreeShow = true;
            setTimeout(() => {
              const dom = $('#show-tree-editor');
              dom?.css({
                'opacity': '1',
                'top': (cursor.line > 0 ? (cursor.line * 18.7) + 24 : 24) + 'px',
                'left': '12px',
                'width': 'calc(100% - 22px)'
              });
            }, 0)
          }
        })
      }
    }, 0);
  }

  onBlur(value: string): void {
    $('.ant-select-tree-dropdown').hide();
    this.checkExpectNoticeExp(value);
  }

  checkExpectNoticeExp(event): void {
    this.isTreeShow = false;
    if (event) {
      const doc = this.cm.codeEditor.getDoc();
      const cursor = doc.getCursor();
      if (this.cm.codeEditor.getSelection()) {
        let text = this.cm.codeEditor.getValue();
        text = text.replace(this.cm.codeEditor.getSelection(), event);
        this.cm.codeEditor.setValue(text);
        cursor.ch = text.length;
      } else {
        const doc = this.cm.codeEditor.getDoc();
        const cursor = doc.getCursor();
        doc.replaceRange("'" + event + "'", cursor);
        cursor.ch = cursor.ch + (event.length + 2);
      }
      this.cm.codeEditor.focus();
      doc.setCursor(cursor);
    }
  }

  onSubmit(): void {
    this.activeModal.close(this.obj.data);
  }
}

@Component({
  standalone: false,
  selector: 'app-facet-editor-modal',
  templateUrl: './facet-editor-dialog.html'
})
export class FacetEditorComponent {
  readonly modalData: any = inject(NZ_MODAL_DATA);
  preferences: any = {};
  data: any = {};
  isList = false;
  variable: any = {};
  favList = [];

  constructor(public activeModal: NzModalRef, private coreService: CoreService) {
  }

  ngOnInit(): void {
    this.preferences = this.modalData.preferences || {};
    this.data = this.modalData.data || {};
    this.isList = this.modalData.isList;
    this.variable = this.coreService.clone(this.data);
    if (this.isList && this.variable.value && (!this.variable.value.list || this.variable.value.list.length === 0)) {
      this.addVariableToArray(this.variable.value);
    }
    this.getFavList();
  }

  private getFavList(): void {
    this.coreService.post('inventory/favorites', {
      types: ['FACET'],
      limit: this.preferences.maxFavoriteEntries || 10
    }).subscribe({
      next: (res: any) => {
        this.favList = res.favorites;
      }
    });
  }

  checkRegularExp(data): void {
    data.invalid = false;
    try {
      new RegExp(data.facet);
    } catch (e) {
      data.invalid = true;
    }
  }

  onSubmit(): void {
    delete this.variable.invalid;
    this.activeModal.close(this.variable);
  }

  addVariableToArray(variable): void {
    const param = {
      name: '',
    };
    if (!variable.list) {
      variable.list = [];
    }
    if (!this.coreService.isLastEntryEmpty(variable.list, 'name', '')) {
      variable.list.push(param);
    }
  }

  removeVariableFromArray(list, index): void {
    list.splice(index, 1);
  }

  cancel(): void {
    this.activeModal.destroy();
  }
}

@Component({
  standalone: false,
  selector: 'app-repeat-editor-modal',
  templateUrl: './repeat-editor-dialog.html'
})
export class RepeatEditorComponent {
  readonly modalData: any = inject(NZ_MODAL_DATA);
  data: any;
  isTooltipVisible: any;
  isNew: boolean;
  object: any = {};

  constructor(public activeModal: NzModalRef, private coreService: CoreService) {
  }

  ngOnInit(): void {
    this.data = this.modalData.data;
    this.isTooltipVisible = this.modalData.isTooltipVisible;
    if (!this.data.TYPE) {
      this.isNew = true;
      this.object.TYPE = 'Periodic';
    } else {
      this.object = clone(this.data);
    }
  }

  onSubmit(): void {
    if (this.object) {
      this.data = this.object;
    }
    this.activeModal.close(this.data);
  }

  onBlur(repeat: NgModel, propertyName: string) {
    this.object[propertyName] = this.coreService.padTime(this.object[propertyName]);
    repeat.control.setErrors({incorrect: false});
    repeat.control.updateValueAndValidity();
  }

  cancel(): void {
    this.activeModal.destroy();
  }
}

@Component({
  standalone: false,
  selector: 'app-time-editor-modal',
  templateUrl: './time-editor-dialog.html'
})
export class TimeEditorComponent {
  readonly modalData: any = inject(NZ_MODAL_DATA);
  data: any;
  period: any;
  isTooltipVisible = false;
  isCycle = false;

  isExist = false;

  object: any = {};

  @ViewChild('timePicker', {static: true}) tp;

  constructor(public activeModal: NzModalRef, private workflowService: WorkflowService, private coreService: CoreService) {
  }

  ngOnInit(): void {
    this.data = this.modalData.data;
    this.period = this.modalData.period;
    this.isTooltipVisible = this.modalData.isTooltipVisible;
    this.isCycle = this.modalData.isCycle;
    if (this.period) {
      const h = Math.floor(((((this.period.startTime % (3600 * 365 * 24)) % (3600 * 30 * 24)) % (3600 * 7 * 24)) % (3600 * 24)) / 3600);
      const m = Math.floor((((((this.period.startTime % (3600 * 365 * 24)) % (3600 * 30 * 24)) % (3600 * 7 * 24)) % (3600 * 24)) % 3600) / 60);
      const s = Math.floor(((((((this.period.startTime % (3600 * 365 * 24)) % (3600 * 30 * 24)) % (3600 * 7 * 24)) % (3600 * 24)) % 3600) % 60));
      this.object.startTime = (h > 9 ? h : '0' + h) + ':' + (m > 9 ? m : '0' + m) + (s > 0 ? (':' + (s > 9 ? s : '0' + s)) : ':00');
      this.object.startTime1 = new Date(new Date().setHours(h, m, s));
      this.object.duration = this.workflowService.convertDurationToHour(this.period.duration);
    }
  }

  onTab(): void {
    this.tp.close();
  }

  selectTime(time, isEditor = false): void {
    this.coreService.selectTime(time, isEditor, this.object, 'start');
  }

  onBlur2(repeat: NgModel, propertyName: string) {
    this.object[propertyName] = this.coreService.padAdmissionTime(this.object[propertyName]);
    repeat.control.setErrors({incorrect: false});
    repeat.control.updateValueAndValidity();
  }

  onSubmit(): void {
    const obj: any = {};
    const h = this.object.startTime1.getHours();
    const m = this.object.startTime1.getMinutes();
    const s = this.object.startTime1.getSeconds();
    obj.startTime = (h * 60 * 60) + (m * 60) + s;
    obj.duration = this.workflowService.convertStringToDuration(this.object.duration, true);
    this.isExist = false;
    if (this.data.periods.length > 0) {
      for (const i in this.data.periods) {
        if (this.data.periods[i].startTime === obj.startTime && this.data.periods[i].duration === obj.duration) {
          if (!(this.period && this.period.startTime === this.data.periods[i].startTime && this.period.duration === this.data.periods[i].duration)) {
            this.isExist = true;
          }
          break;
        }
      }
    }
    if (!this.isExist) {
      this.activeModal.close(obj);
    }
  }

  cancel(): void {
    this.activeModal.destroy();
  }
}

@Component({
  standalone: false,
  selector: 'app-cycle-instruction',
  templateUrl: './cycle-instruction-editor.html'
})
export class CycleInstructionComponent {
  @Input() selectedNode: any;
  @Input() isTooltipVisible = false;
  @Input() timeZone: string;
  schemeList = [];
  days = [];

  constructor(private coreService: CoreService, private modal: NzModalService,
              private workflowService: WorkflowService, private ref: ChangeDetectorRef, private calendarService?: CalendarService) {
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['selectedNode']) {
      this.init();
    }
  }

  static createObj(data, period): any {
    const obj: any = {
      TYPE: !data.frequency ? 'DailyPeriod' : 'WeekdayPeriod'
    };
    if (data.secondOfMonth != undefined) {
      obj.TYPE = 'MonthlyDatePeriod';
      obj.secondOfMonth = data.secondOfMonth + period.startTime;
    } else if (data.lastSecondOfMonth != undefined) {
      obj.TYPE = 'MonthlyLastDatePeriod';
      obj.lastSecondOfMonth = data.lastSecondOfMonth + period.startTime;
    } else if (data.secondOfWeeks != undefined) {
      obj.TYPE = data.secondOfWeeks < 0 ? 'MonthlyLastWeekdayPeriod' : 'MonthlyWeekdayPeriod';
      obj.secondOfWeeks = data.secondOfWeeks + period.startTime;
    } else if (data.date != undefined) {
      obj.TYPE = 'SpecificDatePeriod';
      obj.secondsSinceLocalEpoch = (data.date + period.startTime);
    }
    if (obj.TYPE === 'WeekdayPeriod') {
      obj.secondOfWeek = ((data.secondOfWeek || data.secondOfDay || 0) + period.startTime);
    } else if (obj.TYPE === 'DailyPeriod') {
      obj.secondOfDay = ((data.secondOfDay || 0) + period.startTime);
    }
    obj.duration = period.duration;
    return obj;
  }

  private init(): void {
    if (this.days.length === 0) {
      this.days = this.coreService.getLocale().days;
      this.days.push(this.days[0]);
    }
    this.selectedNode.repeatObject = {};
    this.selectedNode.data = {};
    this.selectedNode.isEdit = false;

    if (this.selectedNode.obj.schedule && typeof this.selectedNode.obj.schedule === 'string') {
      try {
        this.selectedNode.obj.schedule = JSON.parse(this.selectedNode.obj.schedule);
        if (typeof this.selectedNode.obj.schedule === 'string') {
          this.selectedNode.obj.schedule = JSON.parse(this.selectedNode.obj.schedule);
        }
      } catch (e) {
      }
    }

    if (!this.selectedNode.obj.schedule) {
      this.selectedNode.obj.schedule = {};
    }
    if (!this.selectedNode.obj.schedule.schemes) {
      this.selectedNode.obj.schedule.schemes = [];
    }

    if (this.selectedNode.obj.schedule.schemes.length > 0) {
      this.convertSchemeList();
    } else {
      this.schemeList = [];
    }
  }

  private convertSchemeList(): void {
    this.schemeList = [];

    this.selectedNode.obj.schedule.schemes.forEach((item, index) => {

      const obj = {
        periodList: [],
        repeat: this.workflowService.getTextOfRepeatObject(item.repeat || {}),
        index: index
      };

      if (item.admissionTimeScheme && item.admissionTimeScheme.periods) {
        this.workflowService.convertSecondIntoWeek(
          item.admissionTimeScheme,
          obj.periodList,
          this.days,
          {}
        );
      }

      if (item.admissionTimeScheme && item.admissionTimeScheme.restrictedSchemes) {
        const restrictedPeriods = this.getRestrictedPeriodsForScheme(
          item.admissionTimeScheme.restrictedSchemes,
          index
        );
        obj.periodList.push(...restrictedPeriods);
      }

      this.schemeList.push(obj);
    });

    this.ref.markForCheck();
  }


  getRestrictedPeriodsForScheme(restrictedSchemes: any[], schemeIndex: number): any[] {
    const restrictedPeriods = [];

    restrictedSchemes.forEach((scheme, restrictedSchemeIndex) => {
      if (scheme.restriction?.TYPE === 'MonthRestriction' && scheme.periods && scheme.periods.length > 0) {
        const convertedPeriods = this.workflowService.convertAdmissionTimeToList(
          scheme.periods,
          this.days,
          {}
        );

        convertedPeriods.forEach(period => {
          const restrictedPeriod = {
            ...period,
            originalFrequency: period.frequency,
            restriction: {
              TYPE: scheme.restriction.TYPE,
              months: Array.isArray(scheme.restriction.months) ? [...scheme.restriction.months] : []
            },
            schemeIndex: schemeIndex,
            restrictedSchemeIndex: restrictedSchemeIndex,
            isRestricted: true
          };
          restrictedPeriods.push(restrictedPeriod);
        });
      }
    });

    return restrictedPeriods;
  }


  getMonthNames(monthNumbers: number[]): string {
    if (this.calendarService && this.calendarService.getMonths) {
      return this.calendarService.getMonths(monthNumbers);
    }

    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const sortedMonths = [...monthNumbers].sort((a, b) => a - b);
    return sortedMonths.map(num => monthNames[num - 1]).join(', ');
  }

  addScheme(scheme): void {
    scheme.show = true;
    this.selectedNode.isEdit = false;
    this.selectedNode.repeatObject = {};
    this.selectedNode.data = {};

    this.selectedNode.data.schedule = {
      admissionTimeScheme: {
        periods: [],
        restrictedSchemes: []
      }
    };
    this.selectedNode.data.periodList = [];
  }


  editFrequency(data, index, listIndex?): void {
    this.selectedNode.data.schedule = this.selectedNode.obj.schedule.schemes[index];
    this.selectedNode.data.isFromCycle = true;
    const isRestricted = data.isRestricted;
    if (isRestricted) {
      this.selectedNode.isEdit = true;
      this.selectedNode.obj.show = true;
      this.selectedNode.repeatObject = this.schemeList[index].repeat || {};
      this.selectedNode.repeatObject.index = index;
      this.selectedNode.data.restrictedSchemeIndex = data.restrictedSchemeIndex;
      this.selectedNode.obj.listIndex = listIndex;
      this.selectedNode.data.isRestrictedEdit = true;
      this.selectedNode.data.periodList = [];
    } else {
      this.selectedNode.isEdit = listIndex > -1;
      this.selectedNode.obj.show = true;
      this.selectedNode.repeatObject = data.repeat;
      this.selectedNode.repeatObject.index = index;
      this.selectedNode.obj.listIndex = listIndex;
      this.selectedNode.obj.addNewFreq = true;
      this.selectedNode.data.periodList = [];
    }

  }

  removeFrequency(index, list, mainIndex): void {
    const item = list.periodList[index];

    if (item.isRestricted) {
      this.removeRestrictedFrequency(item);
    } else {
      list.periodList.splice(index, 1);
      if (list.periodList.filter(p => !p.isRestricted).length === 0) {
        this.selectedNode.obj.schedule.schemes[mainIndex].admissionTimeScheme.periods = [];
      } else {
        const regularPeriods = list.periodList.filter(p => !p.isRestricted);
        this.selectedNode.obj.schedule.schemes[mainIndex].admissionTimeScheme.periods =
          this.workflowService.convertListToAdmissionTime(regularPeriods);
      }
    }
    this.convertSchemeList();
  }

  removeRestrictedFrequency(restrictedItem: any): void {
    const scheme = this.selectedNode.obj.schedule.schemes[restrictedItem.schemeIndex];
    if (!scheme?.admissionTimeScheme?.restrictedSchemes) return;

    const restrictedScheme = scheme.admissionTimeScheme.restrictedSchemes[restrictedItem.restrictedSchemeIndex];
    if (!restrictedScheme) return;

    const periodList = this.workflowService.convertAdmissionTimeToList(
      restrictedScheme.periods,
      this.days,
      {}
    );

    const filteredPeriods = periodList.filter(p =>
      p.frequency !== restrictedItem.originalFrequency || p.day !== restrictedItem.day
    );

    restrictedScheme.periods = this.workflowService.convertListToAdmissionTime(filteredPeriods);

    if (!restrictedScheme.periods || restrictedScheme.periods.length === 0) {
      scheme.admissionTimeScheme.restrictedSchemes.splice(restrictedItem.restrictedSchemeIndex, 1);

      if (scheme.admissionTimeScheme.restrictedSchemes.length === 0) {
        delete scheme.admissionTimeScheme.restrictedSchemes;
      }
    }
  }

  addPeriod(data, index): void {
    if (data.isRestricted) {
      this.addRestrictedPeriod(data);
    } else {
      this.editPeriod(null, data, index);
    }
  }

  addRestrictedPeriod(restrictedItem: any): void {
    this.editRestrictedPeriod(null, restrictedItem);
  }


  editRestrictedPeriod(period: any, restrictedItem: any): void {
    const modal = this.modal.create({
      nzTitle: undefined,
      nzContent: TimeEditorComponent,
      nzAutofocus: null,
      nzData: {
        data: restrictedItem,
        period,
        isTooltipVisible: this.isTooltipVisible,
        isCycle: true,
        isRestricted: true
      },
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: false
    });

    modal.afterClose.subscribe((res) => {
      if (res) {
        const schemeIndex = restrictedItem.schemeIndex;
        const scheme = this.selectedNode.obj.schedule.schemes[schemeIndex];

        if (scheme.admissionTimeScheme && scheme.admissionTimeScheme.restrictedSchemes) {
          const restrictedSchemeIndex = this.findRestrictedSchemeIndex(schemeIndex, restrictedItem);
          const restrictedScheme = scheme.admissionTimeScheme.restrictedSchemes[restrictedSchemeIndex];

          if (restrictedScheme) {
            if (period) {
              restrictedItem.periods = restrictedItem.periods.filter((item) => {
                return item.text !== period.text;
              });

              const oldObj = CycleInstructionComponent.createObj(restrictedItem, period);
              restrictedScheme.periods = restrictedScheme.periods.filter((item) => {
                return JSON.stringify(item) !== JSON.stringify(oldObj);
              });
            }

            const p: any = {
              startTime: res.startTime,
              duration: res.duration
            };
            p.text = this.workflowService.getText(p.startTime, p.duration);
            restrictedItem.periods.push(p);

            const newObj = CycleInstructionComponent.createObj(restrictedItem, res);
            if (!restrictedScheme.periods) {
              restrictedScheme.periods = [];
            }
            restrictedScheme.periods.push(newObj);
          }
        }

        this.ref.markForCheck();
        this.convertSchemeList();
      }
    });
  }

  findRestrictedSchemeIndex(schemeIndex: number, restrictedItem: any): number {
    const scheme = this.selectedNode.obj.schedule.schemes[schemeIndex];

    if (!scheme?.admissionTimeScheme?.restrictedSchemes) {
      return -1;
    }

    const foundIndex = scheme.admissionTimeScheme.restrictedSchemes.findIndex((restrictedScheme, index) => {
      const match = restrictedScheme.restriction &&
        restrictedScheme.restriction.TYPE === 'MonthRestriction' &&
        JSON.stringify(restrictedScheme.restriction.months.sort()) ===
        JSON.stringify(restrictedItem.restriction.months.sort());
      return match;
    });
    return foundIndex;
  }

  private updateRestrictedSchemeAfterPeriodEdit(restrictedItem: any, oldPeriod: any, newPeriod: any): void {
    const scheme = this.selectedNode.obj.schedule.schemes[restrictedItem.schemeIndex];
    const restrictedScheme = scheme.admissionTimeScheme.restrictedSchemes[restrictedItem.restrictedSchemeIndex];

    if (!restrictedScheme) return;

    const periodList = this.workflowService.convertAdmissionTimeToList(
      restrictedScheme.periods,
      this.days,
      {}
    );

    const periodData = periodList.find(p =>
      p.originalFrequency === restrictedItem.originalFrequency &&
      p.day === restrictedItem.day
    );

    if (periodData) {
      if (oldPeriod) {
        periodData.periods = periodData.periods.filter(p => p !== oldPeriod);
      }

      const p: any = {
        startTime: newPeriod.startTime,
        duration: newPeriod.duration
      };
      p.text = this.workflowService.getText(p.startTime, p.duration);
      periodData.periods.push(p);

      restrictedScheme.periods = this.workflowService.convertListToAdmissionTime(periodList);
    }
  }

  addRepeat(data, index): void {
    this.editRepeat(data, index);
  }

  editRepeat(data, index): void {
    const modal = this.modal.create({
      nzTitle: undefined,
      nzContent: RepeatEditorComponent,
      nzAutofocus: null,
      nzData: {
        data: data.repeat,
        isTooltipVisible: this.isTooltipVisible
      },
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: false
    });
    modal.afterClose.subscribe((res) => {
      if (res) {
        this.selectedNode.obj.schedule.schemes[index].repeat = this.workflowService.convertRepeatObject(res);
        this.convertSchemeList();
      }
    });
  }

  removeRepeat(index): void {
    this.schemeList.splice(index, 1);
    this.selectedNode.obj.schedule.schemes.splice(index, 1);
  }

  editPeriod(period, data, index): void {
    if (data.isRestricted) {
      this.editRestrictedPeriod(period, data);
      return;
    }

    const modal = this.modal.create({
      nzTitle: undefined,
      nzContent: TimeEditorComponent,
      nzAutofocus: null,
      nzData: {
        data,
        period,
        isTooltipVisible: this.isTooltipVisible,
        isCycle: true
      },
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: false
    });
    modal.afterClose.subscribe((res) => {
      if (res) {
        if (period) {
          data.periods = data.periods.filter((item) => {
            return item.text !== period.text;
          });
        }
        const p: any = {
          startTime: res.startTime,
          duration: res.duration
        };
        p.text = this.workflowService.getText(p.startTime, p.duration);
        data.periods.push(p);
        this.ref.markForCheck();
        const obj2 = CycleInstructionComponent.createObj(data, res);
        if (period) {
          const obj = CycleInstructionComponent.createObj(data, period);
          this.selectedNode.obj.schedule.schemes[index].admissionTimeScheme.periods =
            this.selectedNode.obj.schedule.schemes[index].admissionTimeScheme.periods.filter((item) => {
              return JSON.stringify(item) !== JSON.stringify(obj);
            });
        }
        this.selectedNode.obj.schedule.schemes[index].admissionTimeScheme.periods.push(obj2);
      }
    });
  }

  removePeriod(data, period, index): void {
    if (data.isRestricted) {
      this.removeRestrictedPeriodItem(data, period);
      return;
    }

    const obj = CycleInstructionComponent.createObj(data, period);
    data.periods = data.periods.filter((item) => {
      return item !== period;
    });
    this.selectedNode.obj.schedule.schemes[index].admissionTimeScheme.periods =
      this.selectedNode.obj.schedule.schemes[index].admissionTimeScheme.periods.filter((item) => {
        return JSON.stringify(item) !== JSON.stringify(obj);
      });
  }


  removeRestrictedPeriodItem(restrictedItem: any, period: any): void {
    const schemeIndex = restrictedItem.schemeIndex;
    const restrictedSchemeIndex = restrictedItem.restrictedSchemeIndex;
    const scheme = this.selectedNode.obj.schedule.schemes[schemeIndex];
    const restrictedScheme = scheme?.admissionTimeScheme?.restrictedSchemes?.[restrictedSchemeIndex];

    if (!restrictedScheme?.periods) {
      return;
    }

    const obj = CycleInstructionComponent.createObj(restrictedItem, period);
    const periodIndex = restrictedScheme.periods.findIndex(p => JSON.stringify(p) === JSON.stringify(obj));

    if (periodIndex === -1) {
      return;
    }

    restrictedScheme.periods.splice(periodIndex, 1);

    if (restrictedScheme.periods.length === 0) {
      scheme.admissionTimeScheme.restrictedSchemes.splice(restrictedSchemeIndex, 1);

      if (scheme.admissionTimeScheme.restrictedSchemes.length === 0) {
        delete scheme.admissionTimeScheme.restrictedSchemes;
      }
    }

    restrictedItem.periods = restrictedItem.periods.filter(item => item !== period);

    this.convertSchemeList();
  }

  closeScheme(scheme): void {
    scheme.show = false;
    setTimeout(() => {
      let flag1 = true;
      if (this.selectedNode.repeatObject.TYPE === 'Periodic') {
        if (!this.selectedNode.repeatObject.period) {
          flag1 = false;
        }
      } else if (this.selectedNode.repeatObject.TYPE === 'Continuous') {
        if (!this.selectedNode.repeatObject.pause) {
          flag1 = false;
        }
      } else if (this.selectedNode.repeatObject.TYPE === 'Ticking') {
        if (!this.selectedNode.repeatObject.interval) {
          flag1 = false;
        }
      }

      if (flag1) {
        if (!this.selectedNode.isEdit) {
          if (!this.selectedNode.obj.addNewFreq) {
            this.selectedNode.obj.schedule.schemes.push({
              repeat: this.workflowService.convertRepeatObject(this.selectedNode.repeatObject),
              admissionTimeScheme: this.selectedNode.data.schedule.admissionTimeScheme
            });
          }
        } else {
          if (this.selectedNode.repeatObject.index || this.selectedNode.repeatObject.index === 0) {
            this.selectedNode.obj.schedule.schemes[this.selectedNode.repeatObject.index].repeat =
              this.workflowService.convertRepeatObject(this.selectedNode.repeatObject);
          }
        }
      }

      this.selectedNode.repeatObject = {};
      this.selectedNode.data = {};
      this.convertSchemeList();
    }, 100);
  }

  getFrequencyText(item: any): string {
    if (item.isRestricted) {
      if (this.workflowService.getAdmissionFrequencyText) {
        return this.workflowService.getAdmissionFrequencyText(item, item.restriction.months);
      } else {
        const monthText = this.calendarService
          ? this.calendarService.getMonths(item.restriction.months)
          : this.getMonthNames(item.restriction.months);
        return `${item.originalFrequency} in ${monthText}`;
      }
    }
    return item.frequency || 'Every Day';
  }

}

@Component({
  standalone: false,
  selector: 'app-admission-time',
  templateUrl: './admission-time-dialog.html'
})
export class AdmissionTimeComponent {
  @Input() job: any;
  @Input() data: any;
  @Input() timeZone: any;
  @Input() repeatObject: any;
  @Input() isTooltipVisible: boolean;
  @Input() isEdit: boolean;
  @Input() index: number;

  frequency: any = {
    days: [],
    tab: 'weekDays',
    all: false
  };
  days = [];
  isValid = true;
  object: any = {};
  _temp: any;
  selectedMonths = [];
  selectedMonthsU = [];

  countArr = [0, 1, 2, 3, 4];
  countUArr = [1, 2, 3, 4];
  editor: any = {isEnable: false};
  daysOptions = [
    {label: 'monday', value: '1', checked: false},
    {label: 'tuesday', value: '2', checked: false},
    {label: 'wednesday', value: '3', checked: false},
    {label: 'thursday', value: '4', checked: false},
    {label: 'friday', value: '5', checked: false},
    {label: 'saturday', value: '6', checked: false},
    {label: 'sunday', value: '7', checked: false}
  ];
  monthsOptions = [
    {label: 'january', value: '1', checked: false},
    {label: 'february', value: '2', checked: false},
    {label: 'march', value: '3', checked: false},
    {label: 'april', value: '4', checked: false},
    {label: 'may', value: '5', checked: false},
    {label: 'june', value: '6', checked: false},
    {label: 'july', value: '7', checked: false},
    {label: 'august', value: '8', checked: false},
    {label: 'september', value: '9', checked: false},
    {label: 'october', value: '10', checked: false},
    {label: 'november', value: '11', checked: false},
    {label: 'december', value: '12', checked: false}
  ];
  selectedDaysUI: string[] = [];
  selectedMonthsForRestriction = [];
  showMonthRange = true;
  restrictedSchemeIndex = -1;
  tempDates = [];
  allMonthsSelected = false;
  isEditingRestrictedFrequency = false;
  selectedRegularRowIndex: number = -1;
  selectedRestrictedRowIndex: number = -1;
  @Output() close: EventEmitter<any> = new EventEmitter();
  @ViewChild('timePicker', {static: true}) tp;

  constructor(private coreService: CoreService, private modal: NzModalService,
              private workflowService: WorkflowService, private ref: ChangeDetectorRef, public calendarService: CalendarService) {
  }

  get isRestrictedMonthsAllSelected(): boolean {
    return !!(this.selectedMonthsForRestriction && this.selectedMonthsForRestriction.length === 12);
  }


  ngOnInit(): void {
    if (!this.job.admissionTimeScheme) {
      this.job.admissionTimeScheme = {};
    }
    if (this.repeatObject && !this.repeatObject.TYPE) {
      this.repeatObject.TYPE = 'Periodic';
    }
    if (!this.job.admissionTimeScheme.restrictedSchemes) {
      this.job.admissionTimeScheme.restrictedSchemes = [];
    }
    this.days = this.coreService.getLocale().days;
    this.days.push(this.days[0]);


    if (this.isEdit && this.data.isRestrictedEdit) {
      let actualSchemeIndex = -1;
      let localPeriodIndex = -1;
      let periodCounter = 0;

      const regularPeriods = this.workflowService.convertAdmissionTimeToList(this.job.admissionTimeScheme.periods || [], this.days, {});
      periodCounter += regularPeriods.length;

      const schemes = this.job.admissionTimeScheme.restrictedSchemes || [];
      for (let i = 0; i < schemes.length; i++) {
        const scheme = schemes[i];
        const convertedPeriods = this.workflowService.convertAdmissionTimeToList(scheme.periods || [], this.days, {});
        const numPeriodsInScheme = convertedPeriods.length;

        if (this.index >= periodCounter && this.index < periodCounter + numPeriodsInScheme) {
          actualSchemeIndex = i;
          localPeriodIndex = this.index - periodCounter;
          break;
        }
        periodCounter += numPeriodsInScheme;
      }

      if (actualSchemeIndex > -1) {
        const restrictedScheme = this.job.admissionTimeScheme.restrictedSchemes[actualSchemeIndex];
        const periodListForForm = this.workflowService.convertAdmissionTimeToList(restrictedScheme.periods || [], this.days, {});
        const targetPeriod = periodListForForm[localPeriodIndex];

        if (restrictedScheme && targetPeriod) {
          this.isEditingRestrictedFrequency = true;
          this.restrictedSchemeIndex = actualSchemeIndex;
          this.selectedMonthsForRestriction = restrictedScheme.restriction.months.map(m => m.toString());
          this.checkMonths();
          this.onChangeMonths();
          this.editFrequency(targetPeriod);
        } else {
        }
      } else {
        const targetPeriod = regularPeriods[this.index];
        if (targetPeriod) {
          this.isEditingRestrictedFrequency = false;
          this.editFrequency(targetPeriod);
        } else {
        }
      }
    } else {
      if (this.job.admissionTimeScheme.periods && this.job.admissionTimeScheme.periods.length > 0) {
        this.workflowService.convertSecondIntoWeek(this.job.admissionTimeScheme, this.data.periodList, this.days, this.frequency);
        if (this.isEdit && this.data.periodList && this.data.periodList.length > 0) {
          this.editFrequency(this.data.periodList[this.index > -1 ? this.index : 0]);
        }
        if (this.data.periodList.length > 0) {
          if (this.repeatObject && !this.data.periodList[0].frequency) {
            this.frequency.days = ['1', '2', '3', '4', '5', '6', '7'];
            this.frequency.all = true;
          }
        }
      }
    }


    if (this.repeatObject) {
      this.checkDays();
      this.checkFrequency();
    }
  }

  ngOnDestroy(): void {
    this.cleanupAdmissionTimeScheme();
    this.data.periodList = null;
  }

  onTab(): void {
    this.tp.close();
  }

  selectTime(time, isEditor = false): void {
    this.coreService.selectTime(time, isEditor, this.object, 'start');
  }

  dayChange(value: string[]): void {
    this.frequency.days = value;
    this.selectedDaysUI = value;
    this.onChangeDays();
  }

  onChangeDays(): void {
    if (this.frequency.days) {
      this.editor.isEnable = this.frequency.days.length > 0;
      this.frequency.all = this.frequency.days.length === 7;
      this.frequency.days.sort();
    }
  }

  selectAllWeek(): void {
    if (this.frequency.all) {
      this.frequency.days = ['1', '2', '3', '4', '5', '6', '7'];
      this.selectedDaysUI = ['1', '2', '3', '4', '5', '6', '7'];
    } else {
      this.frequency.days = [];
      this.selectedDaysUI = [];
    }
    this.editor.isEnable = this.frequency.days.length > 0;
    this.checkDays();
  }


  selectMonthDaysFunc(value): void {
    if (this.selectedMonths.indexOf(value) === -1) {
      this.selectedMonths.push(value);
    } else {
      this.selectedMonths.splice(this.selectedMonths.indexOf(value), 1);
    }
    this.frequency.selectedMonths = this.coreService.clone(this.selectedMonths);
    this.frequency.selectedMonths.sort();
    this.editor.isEnable = this.selectedMonths.length > 0;
  }

  selectMonthDaysUFunc(value): void {
    if (this.selectedMonthsU.indexOf(value) === -1) {
      this.selectedMonthsU.push(value);
    } else {
      this.selectedMonthsU.splice(this.selectedMonthsU.indexOf(value), 1);
    }
    this.frequency.selectedMonthsU = this.coreService.clone(this.selectedMonthsU);
    this.frequency.selectedMonthsU.sort();
    this.editor.isEnable = this.selectedMonthsU.length > 0;
  }

  getSelectedMonthDays(value): boolean {
    return this.selectedMonths.indexOf(value) !== -1;
  }

  getSelectedMonthDaysU(value): boolean {
    return this.selectedMonthsU.indexOf(value) !== -1;
  }

  selectRegularRow(index: number): void {
    this.selectedRegularRowIndex = index;
    this.selectedRestrictedRowIndex = -1;
  }

  selectRestrictedRow(index: number): void {
    this.selectedRestrictedRowIndex = index;
    this.selectedRegularRowIndex = -1;
  }

  clearRowSelections(): void {
    this.selectedRegularRowIndex = -1;
    this.selectedRestrictedRowIndex = -1;
  }

  changeFrequency(): void {
    if (!this.frequency.isUltimos) {
      this.frequency.isUltimos = 'months';
    }
    this.checkFrequency();
  }

  onFrequencyChange(): void {
    this.editor.isEnable = !!(this.frequency.specificWeekDay && this.frequency.specificWeek);
  }

  monthChange(checkedValues: string[]): void {
    const newValues = checkedValues.map(val => val.toString().trim());

    this.selectedMonthsForRestriction = [...newValues];

    this.allMonthsSelected = this.selectedMonthsForRestriction.length === 12;

    this.onChangeMonths();
  }


  onChangeMonths(): void {
    if (this.selectedMonthsForRestriction) {
      this.selectedMonthsForRestriction.sort();
    }
    this.showMonthRange = this.selectedMonthsForRestriction.length > 0;

    this.allMonthsSelected = this.selectedMonthsForRestriction.length === 12;

    this.updateMonthCheckboxes();
  }


  selectAllMonth(): void {
    if (this.allMonthsSelected) {
      this.selectedMonthsForRestriction = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
    } else {
      this.selectedMonthsForRestriction = [];
    }
    this.updateMonthCheckboxes();
    this.onChangeMonths();
  }

  onBlur(repeat: NgModel, propertyName: string) {
    this.repeatObject[propertyName] = this.coreService.padTime(this.repeatObject[propertyName]);
    repeat.control.setErrors({incorrect: false});
    repeat.control.updateValueAndValidity();
  }

  onBlur2(repeat: NgModel, propertyName: string) {
    const val = this.object[propertyName];

    if (this.isDurationFormat(val)) {
    } else if (this.isTimeFormat(val)) {
      this.object[propertyName] = this.coreService.padAdmissionTime(val);
    } else {
    }

    repeat.control.setErrors({incorrect: false});
    repeat.control.updateValueAndValidity();
  }

  addPeriod(data): void {
    this.editPeriod(null, data);
  }

  removePeriod(data, period): void {
    data.periods = data.periods.filter((item) => {
      return item !== period;
    });
  }

  removeFrequency(data, index): void {
    this.isValid = true;
    this.data.periodList.splice(index, 1);

    if (this.data.periodList.length === 0) {
      if (this.job.admissionTimeScheme) {
        this.job.admissionTimeScheme.periods = [];
      }
    } else {
      this.cleanupAdmissionTimeScheme();
    }

    this.ref.markForCheck();
  }

  closeRuntime(): void {
    this.close.emit();
  }

  resetTab(): void {
    if (this.isEdit) {
      this.closeRuntime();
    } else {
      this.resetFrequencyForm();
      this.frequency.tab = 'weekDays';
      this.object = {};
      this.ref.markForCheck();
    }
  }

  addFrequency(myForm: NgForm): void {
    if (this.data.isFromCycle) {
      this.saveFromCycleInstruction(myForm);
    } else {
      this.saveFromAdmissionTime(myForm);
    }
  }

  private saveFromAdmissionTime(myForm): void {
    this.isValid = true;
    let p: any;
    let periods = [];

    if (this._temp) {
      periods = this._temp.periods || [];
      const originalAdmissionType = this.getOriginalAdmissionType(this._temp);
      const currentAdmissionType = this.frequency.tab;
      const admissionTypeChanged = originalAdmissionType !== currentAdmissionType;

      if (this.restrictedSchemeIndex === -1) {
        const itemToRemove = this._temp;
        this.data.periodList = this.data.periodList.filter(item =>
          !(item.frequency === itemToRemove.frequency &&
            item.day === itemToRemove.day &&
            item.secondOfWeek === itemToRemove.secondOfWeek)
        );
      } else {
      }
    }
    if (this.object.startTime || this.object.duration) {
      p = {};
      if (this.object.startTime) {
        const h = this.object.startTime1.getHours();
        const m = this.object.startTime1.getMinutes();
        const s = this.object.startTime1.getSeconds();
        p.startTime = (h * 60 * 60) + (m * 60) + s;
      } else {
        p.startTime = 0;
      }
      p.duration = this.workflowService.convertStringToDuration(this.object.duration, true);
      p.text = this.workflowService.getText(p.startTime, p.duration);
    } else if (this._temp && periods.length > 0) {
      p = null;
    }

    let periodData;

    if (this._temp && !p && periods.length > 0) {
      periodData = this.createAndProcessPeriods(null, periods);

      if (!periodData || periodData.length === 0) {
        periodData = this.createPeriodDataForAdmissionType(periods);
      }

      if (!periodData || periodData.length === 0) {
        this.validateFormStateForRestriction();
        return;
      }
    } else {
      periodData = this.createAndProcessPeriods(p, periods);
    }

    if (periodData && periodData.length > 0) {
      if (this.restrictedSchemeIndex > -1 && this.selectedMonthsForRestriction.length > 0) {
        const oldScheme = this.job.admissionTimeScheme.restrictedSchemes[this.restrictedSchemeIndex];
        const oldMonths = oldScheme.restriction.months.sort().join(',');
        const newMonths = this.selectedMonthsForRestriction.map(m => parseInt(m)).sort().join(',');

        if (oldMonths === newMonths) {
          this.replacePeriodsInRestrictedScheme(this.restrictedSchemeIndex, this._temp, periodData);
        } else {
          this.removeFromRestrictedScheme(this.restrictedSchemeIndex, [this._temp]);
          this.addToRestrictedScheme(periodData);
        }
        this.restrictedSchemeIndex = -1;
      } else if (this.restrictedSchemeIndex > -1) {
        this.updateRestrictedScheme(periodData);
        this.restrictedSchemeIndex = -1;
      } else if (this.selectedMonthsForRestriction.length > 0) {
        this.addToRestrictedScheme(periodData);
      } else {
        this.addToRegularPeriods(periodData);
      }

      this.forceChangeDetection();
    } else {
      this.isValid = false;
      return;
    }

    this.resetForm();

    if (this.isEdit) {
      this.closeRuntime();
    } else {
      Object.keys(myForm.controls).forEach((key) => {
        const control = myForm.controls[key];
        control.markAsPristine();
        control.markAsUntouched();
      });
    }
    this.clearRowSelections();
  }

  private saveFromCycleInstruction(myForm: NgForm): void {
    this.isValid = true;
    let p: any;
    let periods = [];
    if (this._temp) {
      periods = this._temp.periods || [];
    }
    if (this.object.startTime || this.object.duration) {
      p = {};
      if (this.object.startTime) {
        const h = this.object.startTime1.getHours();
        const m = this.object.startTime1.getMinutes();
        const s = this.object.startTime1.getSeconds();
        p.startTime = (h * 60 * 60) + (m * 60) + s;
      } else {
        p.startTime = 0;
      }
      p.duration = this.workflowService.convertStringToDuration(this.object.duration, true);
      p.text = this.workflowService.getText(p.startTime, p.duration);
    } else if (this._temp && periods.length > 0) {
      p = null;
    }
    let periodData;
    if (this._temp && !p && periods.length > 0) {
      periodData = this.createAndProcessPeriods(null, periods);
      if (!periodData || periodData.length === 0) {
        periodData = this.createPeriodDataForAdmissionType(periods);
      }
      if (!periodData || periodData.length === 0) {
        this.validateFormStateForRestriction();
        return;
      }
    } else {
      // Editing an entry with the pencil: a new time replaces the entry's old times (not added)
      const editedFrequency = (p && this._temp && this.isEdit) ? this._temp.frequency : undefined;
      periodData = this.createAndProcessPeriods(p, periods, editedFrequency);
    }

    if (periodData && periodData.length > 0) {
      if (this.isEdit && this.data.isRestrictedEdit) {
        const originalPeriodObject = CycleInstructionComponent.createObj(this._temp, this._temp.periods[0]);
        const indexToUpdate = this.job.admissionTimeScheme.restrictedSchemes.findIndex(scheme =>
          scheme.periods.some(period => JSON.stringify(period) === JSON.stringify(originalPeriodObject))
        );

        if (indexToUpdate > -1) {
          const oldScheme = this.job.admissionTimeScheme.restrictedSchemes[indexToUpdate];

          if (this.selectedMonthsForRestriction.length === 0) {
            // Only remove if _temp is valid
            if (this._temp) {
              this.removeFromRestrictedScheme(indexToUpdate, [this._temp]);
            }
            // The list is empty when a restricted entry is edited: load the existing regular
            // entries first, otherwise they are overwritten by the new entry on close
            if (!this.data.periodList || this.data.periodList.length === 0) {
              this.data.periodList = [];
              if (this.job.admissionTimeScheme.periods && this.job.admissionTimeScheme.periods.length > 0) {
                this.workflowService.convertSecondIntoWeek(this.job.admissionTimeScheme, this.data.periodList, this.days, {});
              }
            }
            this.addToRegularPeriods(periodData);
            this.forceChangeDetection();
            this.resetAndClose(myForm);
            return;
          }

          const oldMonths = oldScheme.restriction.months.sort().join(',');
          const newMonths = this.selectedMonthsForRestriction.map(m => +m).sort().join(',');

          if (oldMonths === newMonths) {
            this.replacePeriodsInRestrictedScheme(indexToUpdate, this._temp, periodData);
          } else {
            // Only remove if _temp is valid
            if (this._temp) {
              this.removeFromRestrictedScheme(indexToUpdate, [this._temp]);
            }
            this.addToRestrictedScheme(periodData);
          }
        } else {
          this.addToRestrictedScheme(periodData);
        }
      } else {

        if (this.isEdit && this.index > -1 && !this.isEditingRestrictedFrequency && this.selectedMonthsForRestriction.length > 0) {

          if (this.data.periodList && this.data.periodList[this.index]) {
            this.data.periodList.splice(this.index, 1);
            // The cleanup on close skips an empty list, so the moved entry would stay in periods
            if (this.data.periodList.length === 0) {
              this.job.admissionTimeScheme.periods = [];
            }
          }

          this.addToRestrictedScheme(periodData);

        } else if (this.isEdit && this.index > -1 && this.data.periodList[this.index]) {
          this.replaceEditedFrequency(this.index, periodData, p ? [] : periods);

        } else if (this.restrictedSchemeIndex > -1) {
          const oldScheme = this.job.admissionTimeScheme.restrictedSchemes[this.restrictedSchemeIndex];
          const oldMonths = oldScheme.restriction.months.sort().join(',');
          const newMonths = this.selectedMonthsForRestriction.map(m => parseInt(m)).sort().join(',');
          if (oldMonths === newMonths) {
            this.replacePeriodsInRestrictedScheme(this.restrictedSchemeIndex, this._temp, periodData);
          } else {
            // Only remove if _temp is valid
            if (this._temp) {
              this.removeFromRestrictedScheme(this.restrictedSchemeIndex, [this._temp]);
            }
            this.addToRestrictedScheme(periodData);
          }
          this.restrictedSchemeIndex = -1;
        } else if (this.selectedMonthsForRestriction.length > 0) {
          this.addToRestrictedScheme(periodData);
        } else {
          this.addToRegularPeriods(periodData);
        }
      }
    } else {
      this.isValid = false;
      return;
    }
    this.forceChangeDetection();
    this.resetAndClose(myForm);
  }

  /**
   * Replaces the edited row of the cycle's period list with ALL generated rows
   * (several month days, weekdays or specific dates), not only the first one.
   * A generated row whose day already exists as another row is merged into it.
   */
  private replaceEditedFrequency(index: number, periodData: any[], editedPeriods: any[]): void {
    this.data.periodList.splice(index, 1);
    let insertAt = index;
    periodData.forEach(newPeriod => {
      // day is a number in entries loaded from the JSON and a string in entries built by the form
      const existingIndex = this.data.periodList.findIndex(existing =>
        String(existing.day) === String(newPeriod.day) &&
        existing.frequency === newPeriod.frequency &&
        existing.secondOfWeek === newPeriod.secondOfWeek
      );
      if (existingIndex > -1) {
        newPeriod.periods = this.mergeCyclePeriods(this.data.periodList[existingIndex].periods, newPeriod.periods, editedPeriods);
        this.data.periodList[existingIndex] = newPeriod;
      } else {
        this.data.periodList.splice(insertAt++, 0, newPeriod);
      }
    });
  }

  private mergeCyclePeriods(...lists: any[][]): any[] {
    const merged = [];
    lists.forEach(list => {
      (list || []).forEach(period => {
        if (!merged.some(m => m.startTime === period.startTime && m.duration === period.duration)) {
          merged.push(this.coreService.clone(period));
        }
      });
    });
    return merged;
  }

  private resetAndClose(myForm): void {
    this.resetForm();
    if (this.isEdit) {
      this.closeRuntime();
    } else {
      Object.keys(myForm.controls).forEach((key) => {
        const control = myForm.controls[key];
        control.markAsPristine();
        control.markAsUntouched();
      });
    }
    this.clearRowSelections();
  }

  editFrequency(data): void {
    this._temp = this.coreService.clone(data);
    this.selectedMonths = [];
    this.selectedMonthsU = [];

    if (!this.isEditingRestrictedFrequency) {
      this.selectedMonthsForRestriction = [];
      this.showMonthRange = false;
      this.allMonthsSelected = false;
    }

    if (data?.lastSecondOfMonth || data?.secondOfMonth > -1) {
      this.frequency.tab = 'monthDays';
      this.frequency.isUltimos = data.secondOfMonth > -1 ? 'months' : 'ultimos';
      if (this.frequency.isUltimos == 'months') {
        this.selectedMonths.push('' + data.day);
      } else {
        if (data.day === 0) {
          data.day = 1;
        }
        this.selectedMonthsU.push('' + Math.abs(data.day));
      }
    } else if (data?.secondOfWeeks || data?.secondOfWeeks == 0) {
      this.frequency.tab = 'specificWeekDays';
      this.frequency.specificWeekDay = data.specificWeekDay.toString();
      this.frequency.specificWeek = data.specificWeek.toString();
    } else if (data?.date) {
      this.frequency.tab = 'specificDays';
      this.tempDates = [{
        startDate: new Date(data.date * 1000),
        endDate: new Date(data.date * 1000),
        color: 'blue'
      }];
      $('#calendar')['calendar']({
        language: this.coreService.getLocale(),
        clickDay: (e) => {
          this.selectDate(e);
        }
      }).setDataSource(this.tempDates);
    } else {
      this.frequency.tab = 'weekDays';
      this.frequency.days = (!data?.frequency && data?.day == '1') ? ['1', '2', '3', '4', '5', '6', '7'] : [data?.day.toString()];
      this.selectedDaysUI = [...this.frequency.days];
      this.checkDays();
    }

    this.checkMonths();
    this.editor.isEnable = true;
    this.isEditingRestrictedFrequency = false;
    this.ref.markForCheck();
  }

  editPeriod(period, data): void {
    const modal = this.modal.create({
      nzTitle: undefined,
      nzContent: TimeEditorComponent,
      nzAutofocus: null,
      nzData: {
        data,
        period,
        isTooltipVisible: this.isTooltipVisible,
        isCycle: false
      },
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: false
    });

    modal.afterClose.subscribe((res) => {
      if (res) {
        if (period) {
          data.periods = data.periods.filter((item) => {
            return item.text !== period.text;
          });
        }

        const p: any = {
          startTime: res.startTime,
          duration: res.duration
        };
        p.text = this.workflowService.getText(p.startTime, p.duration);

        data.periods.push(p);

        // Clear _temp to avoid stale frequency data interfering with future operations
        this._temp = null;

        this.ref.markForCheck();
        this.isValid = true;

        if (this.restrictedSchemeIndex > -1) {
          this.updateRestrictedSchemeAfterPeriodEdit(data);
        }

        this.data.periodList.forEach((item) => {
          if (item.periods.length === 0) {
            this.isValid = false;
            return;
          }
        });
      }
    });
  }

  editRestrictedFrequency(restrictedItem: any): void {
    this.isEditingRestrictedFrequency = true;

    this.restrictedSchemeIndex = restrictedItem.schemeIndex;
    this.selectedMonthsForRestriction = restrictedItem.restriction.months.map(m => m.toString());
    this.checkMonths();
    this.onChangeMonths();

    const scheme = this.job.admissionTimeScheme.restrictedSchemes[restrictedItem.schemeIndex];
    const originalPeriodList = this.workflowService.convertAdmissionTimeToList(
      scheme.periods,
      this.days,
      this.frequency
    );

    const originalPeriod = originalPeriodList.find(p =>
      p.day === restrictedItem.day &&
      p.frequency === restrictedItem.originalFrequency
    );

    if (originalPeriod) {
      this.editFrequency(originalPeriod);
    }
  }

  editRestrictedPeriod(period: any, restrictedItem: any): void {
    this.restrictedSchemeIndex = restrictedItem.schemeIndex;
    this.selectedMonthsForRestriction = restrictedItem.restriction.months.map(m => m.toString());

    const originalData = {
      day: restrictedItem.day,
      secondOfWeek: restrictedItem.secondOfWeek,
      frequency: restrictedItem.originalFrequency,
      periods: [...restrictedItem.periods]
    };

    this.editPeriod(period, originalData);
  }

  addRestrictedPeriod(restrictedItem: any): void {
    this.restrictedSchemeIndex = restrictedItem.schemeIndex;
    this.selectedMonthsForRestriction = restrictedItem.restriction.months.map(m => m.toString());

    const originalData = {
      day: restrictedItem.day,
      secondOfWeek: restrictedItem.secondOfWeek,
      frequency: restrictedItem.originalFrequency,
      periods: [...restrictedItem.periods]
    };

    this.addPeriod(originalData);
  }

  removeRestrictedPeriodItem(restrictedItem: any, period: any): void {
    restrictedItem.periods = restrictedItem.periods.filter(p => p !== period);

    const scheme = this.job.admissionTimeScheme.restrictedSchemes[restrictedItem.schemeIndex];
    if (scheme) {
      const periodList = this.workflowService.convertAdmissionTimeToList(
        scheme.periods,
        this.days,
        {}
      );

      const periodIndex = periodList.findIndex(p =>
        p.frequency === restrictedItem.originalFrequency && p.day === restrictedItem.day
      );

      if (periodIndex > -1) {
        if (restrictedItem.periods.length === 0) {
          periodList.splice(periodIndex, 1);
        } else {
          periodList[periodIndex].periods = restrictedItem.periods;
        }

        scheme.periods = this.workflowService.convertListToAdmissionTime(periodList);

        if (!scheme.periods || scheme.periods.length === 0) {
          this.removeRestrictedScheme(restrictedItem.schemeIndex);
        }
      }
    }

    this.forceChangeDetection();
  }

  removeRestrictedFrequency(restrictedItem: any): void {
    if (!this.job.admissionTimeScheme?.restrictedSchemes) return;

    const scheme = this.job.admissionTimeScheme.restrictedSchemes[restrictedItem.schemeIndex];
    if (!scheme) return;

    const periodList = this.workflowService.convertAdmissionTimeToList(
      scheme.periods,
      this.days,
      {}
    );

    const filteredPeriods = periodList.filter(p =>
      p.frequency !== restrictedItem.originalFrequency || p.day !== restrictedItem.day
    );

    scheme.periods = this.workflowService.convertListToAdmissionTime(filteredPeriods);

    if (!scheme.periods || scheme.periods.length === 0) {
      this.removeRestrictedScheme(restrictedItem.schemeIndex);
    }
  }

  getRestrictedPeriods(): any[] {
    const restrictedPeriods = [];

    if (this.job.admissionTimeScheme?.restrictedSchemes) {
      this.job.admissionTimeScheme.restrictedSchemes.forEach((scheme, schemeIndex) => {
        if (scheme.restriction?.TYPE === 'MonthRestriction' && scheme.periods) {
          const convertedPeriods = this.workflowService.convertAdmissionTimeToList(
            scheme.periods,
            this.days,
            {}
          );

          convertedPeriods.forEach(period => {
            const frequencyText = this.workflowService.getAdmissionFrequencyText(
              period,
              scheme.restriction.months
            );

            const restrictedPeriod = {
              ...period,
              frequency: frequencyText,
              restrictionText: this.calendarService.getMonths(scheme.restriction.months),
              schemeIndex: schemeIndex,
              originalFrequency: period.frequency,
              restriction: scheme.restriction,
              isRestricted: true
            };
            restrictedPeriods.push(restrictedPeriod);
          });
        }
      });
    }

    return restrictedPeriods;
  }

  validateAdmissionScheme(): boolean {
    const hasPeriods = this.job.admissionTimeScheme &&
      this.job.admissionTimeScheme.periods &&
      this.job.admissionTimeScheme.periods.length > 0;

    const hasValidRestrictedSchemes = this.job.admissionTimeScheme &&
      this.job.admissionTimeScheme.restrictedSchemes &&
      this.job.admissionTimeScheme.restrictedSchemes.length > 0 &&
      this.job.admissionTimeScheme.restrictedSchemes.some(scheme =>
        scheme.periods && scheme.periods.length > 0
      );

    return hasPeriods || hasValidRestrictedSchemes;
  }

  canSave(): boolean {
    return this.validateAdmissionScheme() && this.isValid;
  }

  isDurationFormat(value: string): boolean {
    if (!value) return false;
    const trimmed = value.trim();
    const result = /^(\d+\s*[wdhms](\s+|$))+$/i.test(trimmed);
    return result;
  }

  isTimeFormat(value: string): boolean {
    if (!value) return false;

    const trimmed = value.trim();

    if (trimmed.includes(':')) return true;

    if (/^\d{1,6}$/.test(trimmed)) return true;

    return false;
  }

  getMonthNames(monthNumbers: number[]): string {
    const monthNames = monthNumbers.map(num => {
      const option = this.monthsOptions.find(opt => parseInt(opt.value) === num);
      return option ? this.translateMonth(option.label) : num.toString();
    });
    return monthNames.join(', ');
  }

  private cleanupAdmissionTimeScheme(): void {
    if (!this.job.admissionTimeScheme) {
      this.job.admissionTimeScheme = {};
    }
    if (!this.job.admissionTimeScheme.periods) {
      this.job.admissionTimeScheme.periods = [];
    }

    if (this.job.admissionTimeScheme.restrictedSchemes) {
      this.job.admissionTimeScheme.restrictedSchemes =
        this.job.admissionTimeScheme.restrictedSchemes.filter(scheme =>
          scheme.periods && scheme.periods.length > 0
        );
    }

    if (this.data.periodList && this.data.periodList.length > 0) {
      this.job.admissionTimeScheme.periods = this.workflowService.convertListToAdmissionTime(this.data.periodList);
    }

    if (Object.keys(this.job.admissionTimeScheme).length === 0) {
      delete this.job.admissionTimeScheme;
    }
  }

  private checkFrequency(): void {
    if (this.frequency.tab == 'specificWeekDays') {
      this.onFrequencyChange();
    } else if (this.frequency.tab == 'monthDays') {
      if (this.frequency.isUltimos == 'months') {
        this.editor.isEnable = this.selectedMonths.length != 0;
      } else {
        this.editor.isEnable = this.selectedMonthsU.length != 0;
      }
    } else if (this.frequency.tab == 'weekDays') {
      this.editor.isEnable = this.frequency.days && this.frequency.days.length > 0;
    } else if (this.frequency.tab === 'specificDays') {
      $('#calendar')['calendar']({
        language: this.coreService.getLocale(),
        clickDay: (e) => {
          this.selectDate(e);
        }
      });
    }
  }

  private selectDate(e): void {
    const obj = {
      startDate: e.date,
      endDate: e.date,
      color: 'blue'
    };
    let flag = false;
    let index = 0;
    for (let i = 0; i < this.tempDates.length; i++) {
      if ((new Date(this.tempDates[i].startDate).setHours(0, 0, 0, 0) == new Date(obj.startDate).setHours(0, 0, 0, 0))) {
        flag = true;
        index = i;
        break;
      }
    }
    if (!flag) {
      this.tempDates.push(obj);
    } else {
      this.tempDates.splice(index, 1);
    }
    this.editor.isEnable = this.tempDates.length > 0;
    $('#calendar').data('calendar').setDataSource(this.tempDates);
  }

  private checkDays(): void {
    this.frequency.all = this.frequency.days.length === 7;
    this.daysOptions = this.daysOptions.map(item => {
      return {
        ...item,
        checked: (this.frequency.days ? this.frequency.days.indexOf(item.value) > -1 : false)
      };
    });
  }

  private updateMonthCheckboxes(): void {
    const needsUpdate = this.monthsOptions.some(item => {
      const shouldBeChecked = this.selectedMonthsForRestriction ? this.selectedMonthsForRestriction.indexOf(item.value) > -1 : false;
      return item.checked !== shouldBeChecked;
    });

    if (needsUpdate) {
      this.monthsOptions = this.monthsOptions.map(item => {
        return {
          ...item,
          checked: (this.selectedMonthsForRestriction ? this.selectedMonthsForRestriction.indexOf(item.value) > -1 : false)
        };
      });
    }
  }

  private checkMonths(): void {
    this.updateMonthCheckboxes();
  }

  private translateMonth(monthKey: string): string {
    return monthKey.charAt(0).toUpperCase() + monthKey.slice(1);
  }

  private resetFrequencyForm(): void {
    this._temp = null;
    this.selectedMonths = [];
    this.selectedMonthsU = [];
    this.selectedMonthsForRestriction = [];
    this.selectedDaysUI = []
    this.frequency.days = [];
    this.frequency.all = false;
    this.showMonthRange = false;
    this.allMonthsSelected = false;
    this.restrictedSchemeIndex = -1;
    this.clearRowSelections();
    this.checkDays();
    this.checkMonths();
  }

  private resetForm(): void {
    this.object = {};
    this._temp = null;
    this.selectedMonths = [];
    this.selectedMonthsU = [];
    this.frequency.days = [];
    this.selectedDaysUI = [];
    this.frequency.all = false;
    this.selectedMonthsForRestriction = [];
    this.showMonthRange = false;
    this.allMonthsSelected = false;
    this.checkDays();
    this.checkMonths();
  }

  private validateFormStateForRestriction(): void {
    const issues = [];

    if (!this.selectedMonthsForRestriction || this.selectedMonthsForRestriction.length === 0) {
      issues.push('No months selected for restriction');
    }

    switch (this.frequency.tab) {
      case 'weekDays':
        if (!this.frequency.days || this.frequency.days.length === 0) {
          issues.push('No weekdays selected');
        }
        break;
      case 'specificWeekDays':
        if (!this.frequency.specificWeekDay || !this.frequency.specificWeek) {
          issues.push('Specific week day or week not selected');
        }
        break;
      case 'monthDays':
        if (this.frequency.isUltimos === 'months') {
          if (!this.selectedMonths || this.selectedMonths.length === 0) {
            issues.push('No month days selected');
          }
        } else {
          if (!this.selectedMonthsU || this.selectedMonthsU.length === 0) {
            issues.push('No ultimo days selected');
          }
        }
        break;
      case 'specificDays':
        if (!this.tempDates || this.tempDates.length === 0) {
          issues.push('No specific dates selected');
        }
        break;
    }

    if (issues.length > 0) {
      this.isValid = false;
    } else {
    }
  }

  private getOriginalAdmissionType(tempData: any): string {
    if (tempData.specificWeekDay !== undefined && tempData.specificWeek !== undefined) {
      return 'specificWeekDays';
    } else if (tempData.secondOfMonth !== undefined || tempData.lastSecondOfMonth !== undefined) {
      return 'monthDays';
    } else if (tempData.date !== undefined) {
      return 'specificDays';
    } else {
      return 'weekDays';
    }
  }

  private createPeriodDataForAdmissionType(periods: any[]): any[] {
    const periodData = [];

    switch (this.frequency.tab) {
      case 'weekDays':
        if (this.frequency.days && this.frequency.days.length > 0) {
          this.frequency.days.forEach(day => {
            const d = parseInt(day, 10) - 1;
            periodData.push({
              day: day,
              secondOfWeek: (d * 24 * 3600),
              frequency: this.days[parseInt(day, 10)],
              periods: [...periods]
            });
          });
        }
        break;

      case 'specificWeekDays':
        if (this.frequency.specificWeekDay && this.frequency.specificWeek) {
          const specificWeekDay = parseInt(this.frequency.specificWeekDay, 10);
          const specificWeek = parseInt(this.frequency.specificWeek, 10);
          periodData.push({
            specificWeekDay: specificWeekDay,
            specificWeek: specificWeek,
            secondOfWeeks: (specificWeekDay * 24 * 3600) + ((specificWeek - (specificWeek > 0 ? 1 : 0)) * 7 * 24 * 3600),
            frequency: this.workflowService.getSpecificDay(specificWeek) + ' ' + this.workflowService.getStringDay(specificWeekDay - 1),
            periods: [...periods]
          });
        }
        break;

      case 'monthDays':
        const monthDays = this.frequency.isUltimos === 'months' ? this.selectedMonths : this.selectedMonthsU;
        const isLast = this.frequency.isUltimos !== 'months';

        monthDays.forEach(day => {
          const d = parseInt(day, 10) - 1;
          const periodItem: any = {
            frequency: this.workflowService.getMonthDays(isLast ? -d : day, isLast),
            day: day,
            periods: [...periods]
          };

          if (!isLast) {
            periodItem.secondOfMonth = (d * 24 * 3600);
          } else {
            periodItem.lastSecondOfMonth = -(parseInt(day, 10) * 24 * 3600);
          }

          periodData.push(periodItem);
        });
        break;

      case 'specificDays':
        this.tempDates.forEach(date => {
          const utcDate = Date.UTC(date.startDate.getFullYear(), date.startDate.getMonth(), date.startDate.getDate());
          periodData.push({
            date: this.coreService.getUnixTime(utcDate),
            frequency: this.coreService.getStringDate(utcDate),
            periods: [...periods]
          });
        });
        break;
    }

    return periodData;
  }

  private replacePeriodsInRestrictedScheme(schemeIndex: number, originalPeriod: any, newPeriods: any[]): void {
    const scheme = this.job.admissionTimeScheme.restrictedSchemes[schemeIndex];
    if (!scheme) return;

    const periodList = this.workflowService.convertAdmissionTimeToList(
      scheme.periods,
      this.days,
      {}
    );

    const originalIndex = periodList.findIndex(p =>
      p.frequency === originalPeriod.frequency &&
      p.day === originalPeriod.day &&
      p.secondOfWeek === originalPeriod.secondOfWeek
    );

    if (originalIndex > -1) {
      periodList.splice(originalIndex, 1);
    }

    if (newPeriods && Array.isArray(newPeriods)) {
      newPeriods.forEach(newPeriod => {
        if (!newPeriod) return;

        const exists = periodList.some(existing =>
          existing && existing.frequency === newPeriod.frequency &&
          existing.day === newPeriod.day &&
          existing.secondOfWeek === newPeriod.secondOfWeek
        );

        if (!exists) {
          periodList.push(newPeriod);
        }
      });
    }

    scheme.periods = this.workflowService.convertListToAdmissionTime(periodList);

    if (!scheme.periods || scheme.periods.length === 0) {
      this.removeRestrictedScheme(schemeIndex);
    }
  }

  private addToExistingRestrictedScheme(schemeIndex: number, periodData: any[]): void {
    const scheme = this.job.admissionTimeScheme.restrictedSchemes[schemeIndex];
    if (!scheme) return;

    const newPeriods = this.workflowService.convertListToAdmissionTime(periodData);
    scheme.periods.push(...newPeriods);
  }

  private forceChangeDetection(): void {
    if (this.data.periodList) {
      this.data.periodList = [...this.data.periodList];
    }

    if (this.job.admissionTimeScheme?.restrictedSchemes) {
      this.job.admissionTimeScheme.restrictedSchemes = [...this.job.admissionTimeScheme.restrictedSchemes];
    }

    this.ref.markForCheck();
  }

  private removeFromRestrictedScheme(schemeIndex: number, periodsToRemove: any[]): void {
    const scheme = this.job.admissionTimeScheme.restrictedSchemes[schemeIndex];
    if (!scheme) return;
    const periodList = this.workflowService.convertAdmissionTimeToList(
      scheme.periods,
      this.days,
      {}
    );

    periodsToRemove.forEach(periodToRemove => {
      // Check if periodToRemove is valid and has the required properties
      if (!periodToRemove) return;

      const index = periodList.findIndex(p =>
        p && p.frequency === periodToRemove.frequency &&
        p.day === periodToRemove.day &&
        p.secondOfWeek === periodToRemove.secondOfWeek
      );
      if (index > -1) {
        periodList.splice(index, 1);
      }
    });

    scheme.periods = this.workflowService.convertListToAdmissionTime(periodList);

    if (!scheme.periods || scheme.periods.length === 0) {
      this.removeRestrictedScheme(schemeIndex);
    }
  }

  private updateRestrictedScheme(periodData: any[]): void {
    if (this.restrictedSchemeIndex < 0) return;

    const scheme = this.job.admissionTimeScheme.restrictedSchemes[this.restrictedSchemeIndex];
    if (!scheme) return;

    const convertedPeriods = this.workflowService.convertListToAdmissionTime(periodData);
    scheme.periods = convertedPeriods;

    if (!scheme.periods || scheme.periods.length === 0) {
      this.removeRestrictedScheme(this.restrictedSchemeIndex);
    }
  }

  private updateRestrictedSchemeAfterPeriodEdit(updatedData: any): void {
    if (this.restrictedSchemeIndex < 0) {
      return;
    }

    const scheme = this.job.admissionTimeScheme.restrictedSchemes[this.restrictedSchemeIndex];
    if (!scheme) {
      return;
    }

    const periodList = this.workflowService.convertAdmissionTimeToList(
      scheme.periods,
      this.days,
      {}
    );

    const periodIndex = periodList.findIndex(p =>
      p.frequency === updatedData.frequency && p.day === updatedData.day
    );

    if (periodIndex > -1) {
      periodList[periodIndex].periods = updatedData.periods;
      scheme.periods = this.workflowService.convertListToAdmissionTime(periodList);
      this.forceChangeDetection();
    }
  }

  private addWeekdayFrequency(day, temp, p, isDaily, periods): any {
    const d = parseInt(day, 10) - 1;
    const obj: any = {
      day,
      secondOfWeek: (d * 24 * 3600),
      frequency: isDaily ? '' : this.days[parseInt(day, 10)],
      periods: periods
    };
    this.workflowService.updatePeriod(temp, obj, p);
    if (obj.periods.length === 0) {
      this.isValid = false;
    }
    return obj;
  }

  private addSpecificWeekdayFrequency(frequency, temp, p, periods): any {
    const obj: any = {
      specificWeekDay: frequency.specificWeekDay,
      specificWeek: frequency.specificWeek,
      secondOfWeeks: (frequency.specificWeekDay * 24 * 3600) + ((frequency.specificWeek - (frequency.specificWeek > 0 ? 1 : 0)) * 7 * 24 * 3600),
      frequency: this.workflowService.getSpecificDay(frequency.specificWeek) + ' ' + this.workflowService.getStringDay(frequency.specificWeekDay - 1),
      periods: periods
    };
    this.workflowService.updatePeriod(temp, obj, p);
    if (obj.periods.length === 0) {
      this.isValid = false;
    }
    return obj;
  }

  private addMonthdayFrequency(day, temp, p, isLast, periods): any {
    const d = parseInt(day, 10) - 1;
    const obj: any = {
      frequency: this.workflowService.getMonthDays(isLast ? -d : day, isLast),
      day,
      periods: periods
    };
    if (!isLast) {
      obj.secondOfMonth = (d * 24 * 3600);
    } else {
      obj.lastSecondOfMonth = -(day * 24 * 3600);
    }
    this.workflowService.updatePeriod(temp, obj, p);
    if (obj.periods.length === 0) {
      this.isValid = false;
    }
    return obj;
  }

  private sortBy(array: any[], iteratee: (item: any) => any): any[] {
    return array.sort((a, b) => {
      const aVal = iteratee(a);
      const bVal = iteratee(b);
      return aVal < bVal ? -1 : aVal > bVal ? 1 : 0;
    });
  }

  private addToRestrictedScheme(periodData): void {
    if (!periodData || periodData.length === 0) {
      return;
    }

    const monthNumbers = this.selectedMonthsForRestriction.map(m => parseInt(m, 10)).sort((a, b) => a - b);
    const convertedPeriods = this.workflowService.convertListToAdmissionTime(periodData);

    if (!convertedPeriods || convertedPeriods.length === 0) {
      return;
    }

    if (!this.job.admissionTimeScheme.restrictedSchemes) {
      this.job.admissionTimeScheme.restrictedSchemes = [];
    }

    convertedPeriods.forEach(newPeriod => {
      let added = false;
      for (const scheme of this.job.admissionTimeScheme.restrictedSchemes) {
        const periodExists = scheme.periods.some(p => JSON.stringify(p) === JSON.stringify(newPeriod));
        if (periodExists) {
          const newMonths = [...scheme.restriction.months, ...monthNumbers];
          scheme.restriction.months = Array.from(new Set(newMonths)).sort((a, b) => a - b);
          added = true;
          break;
        }
      }

      if (added) {
        return;
      }

      const targetScheme = this.job.admissionTimeScheme.restrictedSchemes.find(scheme =>
        this.arraysEqual(scheme.restriction.months.sort((a, b) => a - b), monthNumbers)
      );

      if (targetScheme) {
        targetScheme.periods.push(newPeriod);
      } else {
        const newScheme = {
          restriction: {
            TYPE: 'MonthRestriction',
            months: monthNumbers
          },
          periods: [newPeriod]
        };
        this.job.admissionTimeScheme.restrictedSchemes.push(newScheme);
      }
    });

    const mergedSchemes = [];
    this.job.admissionTimeScheme.restrictedSchemes.forEach(scheme => {
      const existing = mergedSchemes.find(s => this.arraysEqual(s.restriction.months, scheme.restriction.months));
      if (existing) {
        existing.periods.push(...scheme.periods);
      } else {
        mergedSchemes.push(scheme);
      }
    });
    this.job.admissionTimeScheme.restrictedSchemes = mergedSchemes;
  }

  private arraysEqual(arr1, arr2): boolean {
    if (arr1.length !== arr2.length) return false;
    for (let i = 0; i < arr1.length; i++) {
      if (arr1[i] !== arr2[i]) return false;
    }
    return true;
  }

  private addToRegularPeriods(periodData): void {
    if (!this.data.periodList) {
      this.data.periodList = [];
    }

    periodData.forEach(newPeriod => {
      const existingIndex = this.data.periodList.findIndex(existing =>
        existing.day === newPeriod.day &&
        existing.frequency === newPeriod.frequency &&
        existing.secondOfWeek === newPeriod.secondOfWeek
      );

      if (existingIndex > -1) {
        this.data.periodList[existingIndex] = newPeriod;
      } else {
        this.data.periodList.push(newPeriod);
      }
    });
  }


  private loadRestrictedScheme(index: number): void {
    const scheme = this.job.admissionTimeScheme.restrictedSchemes[index];
    if (scheme && scheme.restriction.TYPE === 'MonthRestriction') {
      this.restrictedSchemeIndex = index;
      this.selectedMonthsForRestriction = scheme.restriction.months.map(m => m.toString());
      this.checkMonths();
      this.onChangeMonths();
      this.loadPeriodsFromRestrictedScheme(scheme.periods);
    }
  }


  private loadPeriodsFromRestrictedScheme(periods: any[]): void {
    let periodList = this.workflowService.convertAdmissionTimeToList(periods, this.days, this.frequency);
    periodList = periodList.filter(period => period.frequency !== 'Unknown');

    this.data.periodList = periodList;
  }


  /**
   * @param excludeFrequency frequency of the entry being edited: its old periods are not copied,
   *                         so a new time replaces them instead of being added
   */
  private createAndProcessPeriods(p, periods, excludeFrequency?: string): any[] {
    const periodData = [];
    let temp = this.coreService.clone(this.data.periodList || []);
    if (excludeFrequency !== undefined) {
      temp = temp.filter(item => item.frequency !== excludeFrequency);
    }

    const finalPeriods = p ? [p] : periods;

    if (this.frequency.tab === 'weekDays') {
      if (this.frequency.days.length > 0) {
        if (this.frequency.days.length === 7) {
          periodData.push(this.addWeekdayFrequency('1', temp, p, true, finalPeriods));
        } else {
          this.frequency.days.forEach((day) => {
            periodData.push(this.addWeekdayFrequency(day, temp, p, false, finalPeriods));
          });
        }
      }
    } else if (this.frequency.tab === 'specificWeekDays') {
      periodData.push(this.addSpecificWeekdayFrequency(this.frequency, temp, p, finalPeriods));
    } else if (this.frequency.tab === 'monthDays') {
      if (this.frequency.isUltimos === 'months') {
        this.selectedMonths.forEach((day) => {
          periodData.push(this.addMonthdayFrequency(day, temp, p, false, finalPeriods));
        });
      } else {
        this.selectedMonthsU.forEach((day) => {
          periodData.push(this.addMonthdayFrequency(day, temp, p, true, finalPeriods));
        });
      }
    } else if (this.frequency.tab === 'specificDays') {
      this.tempDates = this.sortBy(this.tempDates, (i: any) => i.startDate);
      this.tempDates.forEach(date => {
        const utcDate = Date.UTC(date.startDate.getFullYear(), date.startDate.getMonth(), date.startDate.getDate());
        const obj: any = {
          date: this.coreService.getUnixTime(utcDate),
          frequency: this.coreService.getStringDate(utcDate),
          periods: finalPeriods
        };
        this.workflowService.updatePeriod(temp, obj, p);
        if (obj.periods.length === 0) {
          this.isValid = false;
        }
        periodData.push(obj);
      });
      this.tempDates = [];
      const dom = $('#calendar');
      if (dom.data('calendar')) {
        dom.data('calendar').setDataSource(this.tempDates);
      }
    }

    return periodData;
  }

  private removeRestrictedScheme(index: number): void {
    this.job.admissionTimeScheme.restrictedSchemes.splice(index, 1);
    if (this.job.admissionTimeScheme.restrictedSchemes.length === 0) {
      delete this.job.admissionTimeScheme.restrictedSchemes;
    }
  }
}

@Component({
  standalone: false,
  selector: 'app-find-replace-modal',
  templateUrl: './find-replace-dialog.html'
})
export class FindAndReplaceComponent {
  readonly modalData: any = inject(NZ_MODAL_DATA);
  agents: any = [];
  preferences: any = {};

  listOfAllAgents = [];
  listOfAgents = [];
  object = {
    replace: '',
    agentName: '',
    finds: []
  };

  @ViewChild('selectBox', {static: true}) sb;

  constructor(public activeModal: NzModalRef, private coreService: CoreService) {
  }

  ngOnInit(): void {
    this.agents = this.modalData.agents || [];
    this.preferences = this.modalData.preferences || {};

    this.listOfAllAgents = this.coreService.clone(this.agents);
    this.listOfAgents = this.coreService.clone(this.agents);
    this.listOfAgents.push('*');
  }

  onKeyPress($event): void {
    if ($event.which === '13' || $event.which === 13 || $event.which === '32' || $event.which === 32) {
      const input = $event.target.value;
      $event.target.value = '';
      this.listOfAgents.push(input);
      this.object.finds.push(input);
      $event.preventDefault();
    }
  }

  focusOut(): void {
    if (this.sb.searchValue === '*') {
      this.object.finds = ['*'];
    } else if (this.object.finds.length > 1) {
      this.object.finds = this.object.finds.filter((val) => {
        return val !== '*';
      });
    }
  }

  selectSubagentCluster(cluster): void {
    if (cluster) {
      this.object.agentName = cluster.title;
    } else {
      delete this.object.agentName;
    }
  }

  onSubmit(): void {
    this.activeModal.close(this.object);
  }
}

@Component({
  standalone: false,
  selector: 'app-show-reference',
  templateUrl: './show-reference-dialog.html'
})
export class ShowReferenceComponent {
  readonly modalData: any = inject(NZ_MODAL_DATA);
  type: string;
  obj: any;
  preferences: any;
  data: any = {};

  constructor(public activeModal: NzModalRef, private coreService: CoreService, private calendarService: CalendarService, private translate: TranslateService) {
  }

  ngOnInit(): void {
    this.type = this.modalData.type;
    this.obj = this.modalData.obj;
    this.preferences = this.modalData.preferences;
    this.getReferences();
  }

  private getReferences(): void {
    this.coreService.post('inventory/workflow/references', this.obj).subscribe({
      next: (res: any) => {
        this.data = res;
        if (this.type === 'SCHEDULE') {
          let dateFormat = this.coreService.getDateFormat(this.preferences.dateFormat);
          for (let i in this.data.schedules) {
            for (let j in this.data.schedules[i].calendars) {
              this.calendarService.convertObjToArr(this.data.schedules[i].calendars[j], dateFormat);
            }
          }
        }
      }
    });
  }

  navToObj(path: string, type?): void {
    if (type) {
      this.activeModal.close({
        name: path, type
      });
    } else {
      this.activeModal.close({
        path, type: this.type
      });
    }
  }

  getPeriodStr(period): string {
    let periodStr = null;
    if (period.begin) {
      periodStr = period.begin;
    }
    if (period.end) {
      periodStr = periodStr + '-' + period.end;
    }
    if (period.singleStart) {
      periodStr = this.translate.instant('runtime.label.singleStart') + ': ' + period.singleStart;
    } else if (period.repeat) {
      periodStr = periodStr + ' ' + this.translate.instant('runtime.label.every') + ' ' + this.coreService.getTimeInString(period.repeat);
    }
    return periodStr;
  }
}

@Component({
  standalone: false,
  selector: 'app-job-content',
  templateUrl: './job-text-editor.html'
})
export class JobComponent {
  @Input() schedulerId: any;
  @Input() selectedNode: any;
  @Input() jobs: any;
  @Input() preferences: any;
  @Input() jobResourcesTree = [];
  @Input() documentationTree = [];
  @Input() scriptTree = [];
  @Input() orderPreparation;
  @Input() agents: any = [];
  @Input() isTooltipVisible: boolean;
  @Input() isModal: boolean;
  @Input() exactMatch: boolean;
  @Input() timeZone;
  @Input() checkboxObjects: any = {};
  @Input() workflowPath: any = {};
  @Input() showMoreAdvanceOptions = false;
  @Output() jobTagsEvent = new EventEmitter<any>();
  // Snapshots of presentObj as JSON strings, newest first; presentObj is the current state.
  history: {past: string[], future: string[]} = {past: [], future: []};
  showToken = /\w/;
  error: boolean;
  errorMsg: string;
  invalidName: string;
  obj: any = {};
  isDisplay = true;
  isRuntimeVisible = false;
  fullScreen = false;
  isLengthExceed = false;
  index = 0;
  presentObj: any = {};
  returnCodes: any = {on: 'success'};
  state: any = {};
  isExpandTag = true;
  tagsData: any;
  previousJobName: string;
  jobresources = {
    list: []
  }
  sideBar = {
    isVisible: false
  }
  savedRequestConfig: any;
  object = {
    checked1: false,
    indeterminate1: false,
    setOfCheckedArgu: new Set<string>(),
    checked2: false,
    indeterminate2: false,
    setOfCheckedJobArgu: new Set<string>(),
    checked3: false,
    indeterminate3: false,
    setOfCheckedEnv: new Set<string>(),
    checked4: false,
    indeterminate4: false,
    setOfCheckedNodeArgu: new Set<string>(),
    checked5: false,
    indeterminate5: false,
    setOfCheckedDefaultArgu: new Set<string>()
  };

  variableList = [];
  filteredOptions = [];
  mentionValueList = [];
  copiedParamObjects: any = {};
  hasLicense: boolean;
  isTreeShow = false;
  allTags = [];
  inputVisible = false;
  inputValue = '';
  tags = [];
  subscription: Subscription;
  tabIndex: number = 0;
  @ViewChild('inputElement', {static: false}) inputElement?: ElementRef;
  @ViewChild('codeEditor', {static: false}) cm: any;

  @Output() updateFromJobTemplateFn: EventEmitter<any> = new EventEmitter();

  constructor(public coreService: CoreService, private modal: NzModalService, private ref: ChangeDetectorRef,
              private workflowService: WorkflowService, private dataService: DataService, private message: NzMessageService, public inventoryService: InventoryService) {
    this.subscription = dataService.reloadWorkflowError.subscribe(res => {
      if (res.error) {
        this.error = res.error;
        if (res.msg && res.msg.match('duplicateLabel')) {
          this.errorMsg = res.msg;
        }
        if (res.msg && res.msg.match('Invalid name')) {
          this.invalidName = 'inventory.message.nameIsNotValid';
        } else {
          this.errorMsg = '';
        }
      } else {
        if (res.change && res.change.current && this.selectedNode && this.selectedNode.job) {
          this.jobs = res.change.jobs;
          this.selectedNode.job = {...this.selectedNode.job, ...this.coreService.clone(res.change.current.value)};
          this.setJobProperties();
          this.ref.markForCheck();
          this.isRuntimeVisible = false;
          this.fullScreen = false;
        }
      }
    });
    $('#property-panel').on('show', () => {
      this.reloadScript(50);
    });
  }

  ngOnInit(): void {
    this.index = 0;
    this.isTreeShow = false;
    if (!this.isModal) {
      this.updateVariableList();
    }
    this.initAutoComplete(100);
    this.sideBar.isVisible = false
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['selectedNode']) {
      this.history = {past: [], future: []};
      this.isRuntimeVisible = false;
      this.reset();
      this.init();
      this.presentObj.obj = JSON.stringify(this.selectedNode.obj);
      this.presentObj.job = JSON.stringify(this.selectedNode.job);
      if (this.tabIndex === 2) {
        this.fetchAllJobTags();
        this.fetchJobTags();
      }
    }
    if (changes['orderPreparation']) {
      this.updateVariableList();
    }
    if (changes['isModal']) {
      this.reloadScript();
    }
  }

  ngOnDestroy(): void {
    this.subscription.unsubscribe();
  }

  private initAutoComplete(time = 0): void {
    const self = this;
    setTimeout(() => {
      if (this.cm && this.cm.codeEditor) {
        this.cm.codeEditor.setOption("extraKeys", {
          "Shift-Ctrl-Space": "autocomplete",
          "Tab": (cm) => {
            let spaces = '';
            let tabSize = parseInt(self.preferences.tabSize || 4);
            for (let i = 0; i < tabSize; i++) {
              spaces += ' ';
            }
            cm.replaceSelection(spaces);
          },
          "Ctrl-Space": function (editor) {
            const cursor = editor.getCursor();
            self.isTreeShow = true;
            self.ref.markForCheck();
            setTimeout(() => {
              const dom = $('#show-tree');
              dom?.css({
                'opacity': '1',
                'top': (cursor.line > 0 ? (cursor.line * 18.7) + 24 : 24) + 'px',
                'left': '36px',
                'width': 'calc(100% - 48px)'
              });
            }, 0)
          }
        })
      }
    }, time);
  }

  navToJobTemp(name): void {
    this.dataService.reloadTree.next({navigate: {name, type: InventoryObject.JOBTEMPLATE}});
  }

  changeType(): void {
    if (this.selectedNode.job.executable.TYPE === 'Java') {
      this.selectedNode.job.executable.internalType = 'Java';
    } else if (this.selectedNode.job.executable.TYPE === 'JavaScript') {
      this.selectedNode.job.executable.internalType = 'JavaScript_Graal';
      this.selectedNode.job.executable.script = this.coreService.getDefaultJSFunc();
    } else if (this.selectedNode.job.executable.TYPE === 'Python') {
      this.selectedNode.job.executable.internalType = 'Python_Graal';
      this.selectedNode.job.executable.script = this.coreService.getDefaultPYFunc();
    } else if (this.selectedNode.job.executable.TYPE === 'InternalExecutable') {
      this.selectedNode.job.executable.internalType = 'JITL';
    }

    this.reloadScript();
    this.saveToHistory();
  }

  checkLength(): void {
    const len = JSON.stringify(this.selectedNode.job.notification).length;
    this.isLengthExceed = len > 1000;
  }

  changeAgentSelection($event) {
    if ($event == 'expression') {
      this.selectedNode.job.agentName2 = this.selectedNode.job.agentName;
      if (this.selectedNode.job && this.selectedNode.job.agentName1) {
        this.selectedNode.job.agentName = this.selectedNode.job.agentName1;
        delete this.selectedNode.job.agentName1;
      } else if (this.selectedNode.job.agentName3) {
        this.selectedNode.job.agentName = this.selectedNode.job.agentName3;
        delete this.selectedNode.job.agentName3;
      } else {
        delete this.selectedNode.job.agentName;
      }
    } else {
      if (this.selectedNode.job.agentName2) {
        this.selectedNode.job.agentName1 = this.selectedNode.job.agentName;
        this.selectedNode.job.agentName = this.selectedNode.job.agentName2;
      }
      if (!this.selectedNode.job.agentName1 && this.selectedNode.job.agentName) {
        this.selectedNode.job.agentName3 = this.selectedNode.job.agentName;
        delete this.selectedNode.job.agentName;
      }
      delete this.selectedNode.job.agentName2;
    }
  }

  updateSelectItems(): void {
    const arr = this.selectedNode.obj.defaultArguments.filter(option => option.name);
    const x = [];
    this.variableList.forEach((item) => {
      if (item.value.listParameters) {
        Object.entries(item.value.listParameters).map(([k1, v1]) => {
          x.push({name: k1, value: v1});
        });
      } else {
        x.push(item);
      }
    });
    this.mentionValueList = [...x, ...arr];
    this.filteredOptions = [...x, ...arr];
    this.ref.markForCheck();
  }

  reloadScript(time = 5): void {
    this.isDisplay = false;
    setTimeout(() => {
      this.isDisplay = true;
      this.initAutoComplete();
      this.ref.markForCheck();
    }, time);
  }

  updateVariableList(): void {
    if (this.orderPreparation && this.orderPreparation.parameters && !isEmpty(this.orderPreparation.parameters)) {
      this.variableList = Object.entries(this.orderPreparation.parameters).map(([k, v]) => {
        return {name: k, value: v};
      });
    }
    this.updateSelectItems();
  }

  tabChange($event): void {
    this.tabIndex = $event.index;
    if ($event.index === 0) {
      this.updateSelectItems();
    } else if ($event.index === 2) {
      this.fetchAllJobTags()
      this.fetchJobTags()
    }
  }

  expandCollapseTags(): void {
    this.isExpandTag = !this.isExpandTag;
  }

  getTemplateData(): void {
    this.coreService.post('job_template', {
      jobTemplatePath: this.selectedNode.job.jobTemplate.name
    }).subscribe({
      next: (res) => {
        this.filteredOptions = [];
        for (const key in res.jobTemplate.arguments) {
          let flag = true;
          for (const i in this.selectedNode.job.executable?.arguments) {
            if (key == this.selectedNode.job.executable?.arguments[i].name) {
              this.selectedNode.job.executable.arguments[i].isRequired = res.jobTemplate.arguments[key].required;
              res.jobTemplate.arguments[key].selected = true;
              flag = false;
              break;
            }
          }
          if (flag && res.jobTemplate.arguments[key].required) {
            res.jobTemplate.arguments[key].selected = true;
            this.selectedNode.job.executable.arguments.push({
              name: res.jobTemplate.arguments[key].name,
              value: res.jobTemplate.arguments[key].value?.value,
              isRequired: res.jobTemplate.arguments[key].value?.isRequired
            });
          }
          if (res.jobTemplate.arguments[key].type === 'String') {
            res.jobTemplate.arguments[key].default = this.coreService.toShownValue(res.jobTemplate.arguments[key].default, 'E');
          } else if (res.jobTemplate.arguments[key].type === 'Boolean') {
            res.jobTemplate.arguments[key].default = (res.jobTemplate.arguments[key].default === true || res.jobTemplate.arguments[key].default === 'true');
          }
          this.filteredOptions.push({
            name: key,
            selected: res.jobTemplate.arguments[key].selected,
            value: {
              type: res.jobTemplate.arguments[key].type,
              isRequired: res.jobTemplate.arguments[key].required,
              value: res.jobTemplate.arguments[key].default
            }
          });
        }
        this.ref.markForCheck();
      }
    });
  }

  focusChange(): void {
    this.obj.script = false;
  }

  selectSubagentCluster(cluster): void {
    if (cluster) {
      this.selectedNode.job.agentName1 = cluster.title;
    } else {
      delete this.selectedNode.job.agentName1;
    }
  }

  openJobWizard(): void {
    const modal = this.modal.create({
      nzTitle: undefined,
      nzContent: JobWizardComponent,
      nzClassName: 'lg',
      nzAutofocus: null,
      nzData: {
        existingJob: this.selectedNode.job,
        node: this.selectedNode.obj,
        parameters: this.orderPreparation.parameters
      },
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: false
    });
    modal.afterClose.subscribe(result => {
      if (result) {
        this.updateJobFromWizardJob(result);
        if (this.selectedNode.job.jobTemplate && this.selectedNode.job.jobTemplate.name) {
          this.getTemplateData();
        }
      }
    });
  }

  openAPIRequest(): void {
    this.sideBar.isVisible = true
  }

  private updateJobFromWizardJob(result): void {
    this.selectedNode.job.executable.TYPE = result.executable.TYPE;
    this.selectedNode.job.executable.className = result.executable.className;
    this.selectedNode.job.executable.script = result.executable.script;
    this.selectedNode.job.executable.internalType = result.executable.internalType || 'JITL';
    this.selectedNode.job.executable.v1Compatible = result.executable.v1Compatible;
    if (result.executable.internalType === 'JavaScript_Graal') {
      this.selectedNode.job.executable.TYPE = "JavaScript";
    }
    if (result.executable.internalType === 'Python_Graal') {
      this.selectedNode.job.executable.TYPE = "Python";
    } else if (result.executable.internalType === 'Java') {
      this.selectedNode.job.executable.TYPE = "Java";
    }
    if (this.selectedNode.job.executable.TYPE === 'InternalExecutable' || this.selectedNode.job.executable.TYPE === 'Java'
      || this.selectedNode.job.executable.TYPE === 'JavaScript' || this.selectedNode.job.executable.TYPE === 'Python') {
      this.selectedNode.job.executable.arguments = result.executable.arguments || [];
      if (!isArray(this.selectedNode.job.executable.arguments)) {
        this.selectedNode.job.executable.arguments = this.coreService.convertObjectToArray(this.selectedNode.job.executable, 'arguments');
        this.selectedNode.job.executable.arguments.forEach((argu) => {
          this.coreService.loadExpressionRow(argu, 'E');
        });
      }
      this.selectedNode.job.executable.jobArguments = result.executable.jobArguments || [];
      if (!isArray(this.selectedNode.job.executable.jobArguments)) {
        this.selectedNode.job.executable.jobArguments = this.coreService.convertObjectToArray(this.selectedNode.job.executable, 'jobArguments');
        this.selectedNode.job.executable.jobArguments.forEach((argu) => {
          this.coreService.loadExpressionRow(argu, 'E');
        });
      }
    } else {
      this.selectedNode.job.executable.env = result.executable.env || [];
      if (!isArray(this.selectedNode.job.executable.env)) {
        this.selectedNode.job.executable.env = this.coreService.convertObjectToArray(this.selectedNode.job.executable, 'env');
        this.selectedNode.job.executable.env.forEach((env) => {
          this.coreService.loadExpressionRow(env, 'E');
        });
      }
    }
    this.selectedNode.job.executable.login = result.executable.login || {};
    this.selectedNode.job.executable.returnCodeMeaning = result.executable.returnCodeMeaning || {};
    if (result.notification) {
      this.selectedNode.job.notification = result.notification || {mail: {}};
    }
    this.selectedNode.job.title = result.title;
    this.selectedNode.job.documentationName = result.documentationName;
    if (result.jobTemplateName) {
      this.selectedNode.job.jobTemplate = {name: result.jobTemplateName, hash: result.hash};
      this.getJobTemplate();
    } else {
      delete this.selectedNode.job.jobTemplate;
    }
    if (result.admissionTimeScheme) {
      this.selectedNode.job.admissionTimeScheme = result.admissionTimeScheme;
    }
    if (result.jobTemplateName) {
      this.selectedNode.job.criticality = result.criticality;
      this.selectedNode.job.warnIfShorter = result.warnIfShorter;
      this.selectedNode.job.warnIfLonger = result.warnIfLonger;
      this.selectedNode.job.timeout = result.timeout;
      this.selectedNode.job.timeout1 = this.workflowService.convertDurationToString(this.selectedNode.job.timeout);
      this.selectedNode.job.graceTimeout = result.graceTimeout;
      this.selectedNode.job.graceTimeout1 = this.workflowService.convertDurationToString(this.selectedNode.job.graceTimeout);
      this.selectedNode.job.failOnErrWritten = result.failOnErrWritten;
      this.selectedNode.job.warnOnErrWritten = result.warnOnErrWritten;
      this.selectedNode.job.skipIfNoAdmissionForOrderDay = result.skipIfNoAdmissionForOrderDay;
      this.selectedNode.job.killAtEndOfAdmissionPeriod = result.killAtEndOfAdmissionPeriod;
      this.selectedNode.job.parallelism = result.parallelism;
      this.selectedNode.job.jobResourceNames = result.jobResourceNames || [];
    }
    if (!this.selectedNode.job.notification) {
      this.selectedNode.job.notification = {
        mail: {}
      };
    } else {
      if (!this.selectedNode.job.notification?.mail) {
        this.selectedNode.job.notification.mail = {};
      }
    }
    this.shouldShowAPIRequestButton()
    this.ref.markForCheck();
  }

  showEditor(mode): void {
    const modal = this.modal.create({
      nzTitle: undefined,
      nzContent: ScriptEditorComponent,
      nzClassName: 'lg script-editor',
      nzAutofocus: null,
      nzData: {
        script: this.selectedNode.job.executable.script,
        mode,
        scriptTree: this.scriptTree,
        tabSize: this.preferences.tabSize,
        disabled: (this.selectedNode.job && this.selectedNode.job.jobTemplate && this.selectedNode.job.jobTemplate.name)
      },
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: false
    });
    modal.afterClose.subscribe(result => {
      if (result) {
        this.selectedNode.job.executable.script = result;
        this.ref.markForCheck();
        this.saveToHistory();
      }
    });
  }

  showRuntime(): void {
    this.selectedNode.periodList = [];
    this.isRuntimeVisible = true;
  }

  closeRuntime(): void {
    this.isRuntimeVisible = false;
  }

  drop(event: CdkDragDrop<string[]>, list: Array<any>): void {
    moveItemInArray(list, event.previousIndex, event.currentIndex);
    if (event.previousIndex !== event.currentIndex) {
      this.saveToHistory();
    }
  }

  onAllChecked(obj: any, type: string, isChecked: boolean): void {
    obj[type === 'nodeArguments' ? 'defaultArguments' : type].forEach(item => this.updateCheckedSet(obj[type === 'nodeArguments' ? 'defaultArguments' : type], type, item.name, isChecked));
  }

  onItemChecked(obj: any, type: string, name: string, checked: boolean): void {
    this.updateCheckedSet(obj[type === 'nodeArguments' ? 'defaultArguments' : type], type, name, checked);
  }

  updateCheckedSet(list: Array<any>, type: string, name: string, checked: boolean): void {
    if (type === 'arguments') {
      if (name) {
        if (checked) {
          this.object.setOfCheckedArgu.add(name);
        } else {
          this.object.setOfCheckedArgu.delete(name);
        }
      }
      this.object.checked1 = list.every(item => {
        return this.object.setOfCheckedArgu.has(item.name);
      });
      this.object.indeterminate1 = this.object.setOfCheckedArgu.size > 0 && !this.object.checked1;
    } else if (type === 'jobArguments') {
      if (name) {
        if (checked) {
          this.object.setOfCheckedJobArgu.add(name);
        } else {
          this.object.setOfCheckedJobArgu.delete(name);
        }
      }
      this.object.checked2 = list.every(item => {
        return this.object.setOfCheckedJobArgu.has(item.name);
      });
      this.object.indeterminate2 = this.object.setOfCheckedJobArgu.size > 0 && !this.object.checked2;
    } else if (type === 'env') {
      if (name) {
        if (checked) {
          this.object.setOfCheckedEnv.add(name);
        } else {
          this.object.setOfCheckedEnv.delete(name);
        }
      }
      this.object.checked3 = list.every(item => {
        return this.object.setOfCheckedEnv.has(item.name);
      });
      this.object.indeterminate3 = this.object.setOfCheckedEnv.size > 0 && !this.object.checked3;
    } else if (type === 'nodeArguments') {
      if (name) {
        if (checked) {
          this.object.setOfCheckedNodeArgu.add(name);
        } else {
          this.object.setOfCheckedNodeArgu.delete(name);
        }
      }
      this.object.checked4 = list.every(item => {
        return this.object.setOfCheckedNodeArgu.has(item.name);
      });
      this.object.indeterminate4 = this.object.setOfCheckedNodeArgu.size > 0 && !this.object.checked4;
    } else {
      if (name) {
        if (checked) {
          this.object.setOfCheckedDefaultArgu.add(name);
        } else {
          this.object.setOfCheckedDefaultArgu.delete(name);
        }
      }
      this.object.checked5 = list.every(item => {
        return this.object.setOfCheckedDefaultArgu.has(item.name);
      });
      this.object.indeterminate5 = this.object.setOfCheckedDefaultArgu.size > 0 && !this.object.checked5;
    }
  }

  fitToScreen(): void {
    this.fullScreen = !this.fullScreen;
  }

  cutParam(type): void {
    this.cutCopyOperation(type, 'CUT');
  }

  copyParam(type): void {
    this.cutCopyOperation(type, 'COPY');
  }

  private cutOperation(): void {
    if (this.copiedParamObjects.type) {
      let list = this.getList(this.copiedParamObjects.type);
      if (this.copiedParamObjects.operation === 'CUT' && list && list.length > 0) {
        list = list.filter(item => {
          if (this.copiedParamObjects.type === 'arguments') {
            return !this.object.setOfCheckedArgu.has(item.name);
          } else if (this.copiedParamObjects.type === 'jobArguments') {
            return !this.object.setOfCheckedJobArgu.has(item.name);
          } else if (this.copiedParamObjects.type === 'env') {
            return !this.object.setOfCheckedEnv.has(item.name);
          } else if (this.copiedParamObjects.type === 'nodeArguments') {
            return !this.object.setOfCheckedNodeArgu.has(item.name);
          } else {
            return !this.object.setOfCheckedDefaultArgu.has(item.name);
          }
        });
        if (this.copiedParamObjects.type === 'arguments') {
          this.selectedNode.job.executable.arguments = list;
        } else if (this.copiedParamObjects.type === 'jobArguments') {
          this.selectedNode.job.executable.jobArguments = list;
        } else if (this.copiedParamObjects.type === 'env') {
          this.selectedNode.job.executable.env = list;
        } else if (this.copiedParamObjects.type === 'nodeArguments') {
          this.selectedNode.obj.defaultArguments = list;
        } else {
          this.selectedNode.job.defaultArguments = list;
        }
      }
    }
  }

  encryptAllEnvVariables(): void {
    let selectedAgent = [];
    const selectedEnvs = this.selectedNode.job.executable.env.filter(env =>
      this.object.setOfCheckedEnv.has(env.name) && env.value
    );
    if (selectedEnvs.length > 0) {
      const modal = this.modal.create({
        nzTitle: undefined,
        nzContent: EncryptArgumentModalComponent,
        nzAutofocus: null,
        nzData: {
          argu: selectedEnvs,
          selectedAgent,
          type: 'job',
          isBulkOperation: true,
          controllerId: this.schedulerId
        },
        nzFooter: null,
        nzClosable: false
      });
      modal.afterClose.subscribe(result => {
        if (result) {
          result.forEach((encryptedEnv, index) => {
            const originalEnvIndex = this.selectedNode.job.executable.env.findIndex(env => env.name === selectedEnvs[index].name);
            if (originalEnvIndex !== -1) {
              if (typeof this.selectedNode.job.executable.env[originalEnvIndex].value === 'object') {
                this.selectedNode.job.executable.env[originalEnvIndex].value.default = "'" + encryptedEnv.value.default + "'";
              } else {
                this.selectedNode.job.executable.env[originalEnvIndex].value = "'" + encryptedEnv.value + "'";
              }
            }
          });
          this.updateVariableList();
        }
      });
    }
  }

  encryptAllNodeArguments(): void {
    let selectedAgent = [];
    const selectedEnvs = this.selectedNode.obj.defaultArguments.filter(env =>
      this.object.setOfCheckedNodeArgu.has(env.name) && env.value
    );
    if (selectedEnvs.length > 0) {
      const modal = this.modal.create({
        nzTitle: undefined,
        nzContent: EncryptArgumentModalComponent,
        nzAutofocus: null,
        nzData: {
          argu: selectedEnvs,
          selectedAgent,
          type: 'job',
          isBulkOperation: true,
          controllerId: this.schedulerId
        },
        nzFooter: null,
        nzClosable: false
      });
      modal.afterClose.subscribe(result => {
        if (result) {
          result.forEach((encryptedEnv, index) => {
            const originalEnvIndex = this.selectedNode.obj.defaultArguments.findIndex(env => env.name === selectedEnvs[index].name);
            if (originalEnvIndex !== -1) {
              if (typeof this.selectedNode.obj.defaultArguments[originalEnvIndex].value === 'object') {
                this.selectedNode.obj.defaultArguments[originalEnvIndex].value.default = encryptedEnv.value.default;
              } else {
                this.selectedNode.obj.defaultArguments[originalEnvIndex].value = encryptedEnv.value;
              }
            }
          });
          this.updateVariableList();
        }
      });
    }
  }

  encryptAllDefaultArguments(): void {
    let selectedAgent = [];
    const selectedEnvs = this.selectedNode.job.defaultArguments.filter(env =>
      this.object.setOfCheckedDefaultArgu.has(env.name) && env.value
    );
    if (selectedEnvs.length > 0) {
      const modal = this.modal.create({
        nzTitle: undefined,
        nzContent: EncryptArgumentModalComponent,
        nzAutofocus: null,
        nzData: {
          argu: selectedEnvs,
          selectedAgent,
          type: 'job',
          isBulkOperation: true,
          controllerId: this.schedulerId
        },
        nzFooter: null,
        nzClosable: false
      });
      modal.afterClose.subscribe(result => {
        if (result) {
          result.forEach((encryptedEnv, index) => {
            const originalEnvIndex = this.selectedNode.obj.defaultArguments.findIndex(env => env.name === selectedEnvs[index].name);
            if (originalEnvIndex !== -1) {
              if (typeof this.selectedNode.obj.defaultArguments[originalEnvIndex].value === 'object') {
                this.selectedNode.obj.defaultArguments[originalEnvIndex].value.default = encryptedEnv.value.default;
              } else {
                this.selectedNode.obj.defaultArguments[originalEnvIndex].value = encryptedEnv.value;
              }
            }
          });
          this.updateVariableList();
        }
      });
    }
  }

  encryptAllArguments(): void {
    let selectedAgent = [];
    const selectedArgs = this.selectedNode.job.executable.arguments.filter(argu =>
      this.object.setOfCheckedArgu.has(argu.name) &&
      (argu.value && (typeof argu.value !== 'object' || argu.value.default))
    );
    if (selectedArgs.length > 0) {
      const modal = this.modal.create({
        nzTitle: undefined,
        nzContent: EncryptArgumentModalComponent,
        nzAutofocus: null,
        nzData: {
          argu: selectedArgs,
          selectedAgent,
          type: 'job',
          isBulkOperation: true,
          controllerId: this.schedulerId
        },
        nzFooter: null,
        nzClosable: false,
        nzMaskClosable: false
      });
      modal.afterClose.subscribe(result => {
        if (result) {
          result.forEach((encryptedArg, index) => {
            const originalArgIndex = this.selectedNode.job.executable.arguments.findIndex(arg => arg.name === selectedArgs[index].name);
            if (originalArgIndex !== -1) {
              if (typeof this.selectedNode.job.executable.arguments[originalArgIndex].value === 'object') {
                this.selectedNode.job.executable.arguments[originalArgIndex].value.default = encryptedArg.value.default;
              } else {
                this.selectedNode.job.executable.arguments[originalArgIndex].value = encryptedArg.value;
              }
            }
          });
          this.updateVariableList();
        }
      });
    }
  }


  encryptAllJobArguments(): void {
    let selectedAgent = [];
    const selectedEnvs = this.selectedNode.job.executable.jobArguments.filter(env =>
      this.object.setOfCheckedJobArgu.has(env.name) && env.value
    );
    if (selectedEnvs.length > 0) {
      const modal = this.modal.create({
        nzTitle: undefined,
        nzContent: EncryptArgumentModalComponent,
        nzAutofocus: null,
        nzData: {
          argu: selectedEnvs,
          selectedAgent,
          type: 'job',
          isBulkOperation: true,
          controllerId: this.schedulerId
        },
        nzFooter: null,
        nzClosable: false
      });
      modal.afterClose.subscribe(result => {
        if (result) {
          result.forEach((encryptedEnv, index) => {
            const originalEnvIndex = this.selectedNode.job.executable.jobArguments.findIndex(env => env.name === selectedEnvs[index].name);
            if (originalEnvIndex !== -1) {
              if (typeof this.selectedNode.job.executable.jobArguments[originalEnvIndex].value === 'object') {
                this.selectedNode.job.executable.jobArguments[originalEnvIndex].value.default = encryptedEnv.value.default;
              } else {
                this.selectedNode.job.executable.jobArguments[originalEnvIndex].value = encryptedEnv.value;
              }
            }
          });
          this.updateVariableList();
        }
      });
    }
  }

  private reset(): void {
    this.object = {
      checked1: false,
      indeterminate1: false,
      setOfCheckedArgu: new Set<string>(),
      checked2: false,
      indeterminate2: false,
      setOfCheckedJobArgu: new Set<string>(),
      checked3: false,
      indeterminate3: false,
      setOfCheckedEnv: new Set<string>(),
      checked4: false,
      indeterminate4: false,
      setOfCheckedNodeArgu: new Set<string>(),
      checked5: false,
      indeterminate5: false,
      setOfCheckedDefaultArgu: new Set<string>()
    };
  }

  private cutCopyOperation(type, operation): void {
    if (type === 'arguments') {
      this.object.checked2 = false;
      this.object.indeterminate2 = false;
      this.object.checked3 = false;
      this.object.indeterminate3 = false;
      this.object.checked4 = false;
      this.object.indeterminate4 = false;
      this.object.checked5 = false;
      this.object.indeterminate5 = false;
      this.object.setOfCheckedJobArgu.clear();
      this.object.setOfCheckedEnv.clear();
      this.object.setOfCheckedNodeArgu.clear();
      this.object.setOfCheckedDefaultArgu.clear();
    } else if (type === 'jobArguments') {
      this.object.checked1 = false;
      this.object.indeterminate1 = false;
      this.object.checked3 = false;
      this.object.indeterminate3 = false;
      this.object.checked4 = false;
      this.object.indeterminate4 = false;
      this.object.checked5 = false;
      this.object.indeterminate5 = false;
      this.object.setOfCheckedArgu.clear();
      this.object.setOfCheckedEnv.clear();
      this.object.setOfCheckedNodeArgu.clear();
      this.object.setOfCheckedDefaultArgu.clear();
    } else if (type === 'env') {
      this.object.checked1 = false;
      this.object.indeterminate1 = false;
      this.object.checked2 = false;
      this.object.indeterminate2 = false;
      this.object.checked4 = false;
      this.object.indeterminate4 = false;
      this.object.checked5 = false;
      this.object.indeterminate5 = false;
      this.object.setOfCheckedArgu.clear();
      this.object.setOfCheckedJobArgu.clear();
      this.object.setOfCheckedNodeArgu.clear();
      this.object.setOfCheckedDefaultArgu.clear();
    } else if (type === 'nodeArguments') {
      this.object.checked1 = false;
      this.object.indeterminate1 = false;
      this.object.checked2 = false;
      this.object.indeterminate2 = false;
      this.object.checked3 = false;
      this.object.indeterminate3 = false;
      this.object.checked5 = false;
      this.object.indeterminate5 = false;
      this.object.setOfCheckedArgu.clear();
      this.object.setOfCheckedJobArgu.clear();
      this.object.setOfCheckedEnv.clear();
      this.object.setOfCheckedDefaultArgu.clear();
    } else {
      this.object.checked1 = false;
      this.object.indeterminate1 = false;
      this.object.checked2 = false;
      this.object.indeterminate2 = false;
      this.object.checked3 = false;
      this.object.indeterminate3 = false;
      this.object.checked4 = false;
      this.object.indeterminate4 = false;
      this.object.setOfCheckedArgu.clear();
      this.object.setOfCheckedJobArgu.clear();
      this.object.setOfCheckedEnv.clear();
      this.object.setOfCheckedNodeArgu.clear();
    }
    let list = this.getList(type);

    let itemsToCopy = list.filter(item => {
      if (operation === 'CUT' && item.isRequired) {
        return false;
      }
      switch (type) {
        case 'arguments':
          return this.object.setOfCheckedArgu.has(item.name);
        case 'jobArguments':
          return this.object.setOfCheckedJobArgu.has(item.name);
        case 'env':
          return this.object.setOfCheckedEnv.has(item.name);
        case 'nodeArguments':
          return this.object.setOfCheckedNodeArgu.has(item.name);
        default:
          return this.object.setOfCheckedDefaultArgu.has(item.name);
      }
    });

    if (itemsToCopy.length === 0) {
      itemsToCopy = list;
    } else {
      this.resetCheckedStates(type);
    }

    this.copiedParamObjects = {operation, type, data: itemsToCopy, name: this.selectedNode.obj.jobName};
    this.coreService.tabs._configuration.copiedParamObjects = this.coreService.clone(this.copiedParamObjects);

    if (itemsToCopy.length > 0) {
      this.coreService.showCopyMessage(this.message, operation === 'CUT' ? 'cut' : 'copied');
    }
  }

  private resetCheckedStates(type: string): void {
    switch (type) {
      case 'arguments':
        this.object.setOfCheckedArgu.clear();
        break;
      case 'jobArguments':
        this.object.setOfCheckedJobArgu.clear();
        break;
    }
  }

  private getList(type): Array<any> {
    if (type === 'arguments') {
      return this.selectedNode.job.executable.arguments;
    } else if (type === 'jobArguments') {
      return this.selectedNode.job.executable.jobArguments;
    } else if (type === 'env') {
      return this.selectedNode.job.executable.env;
    } else if (type === 'nodeArguments') {
      return this.selectedNode.obj.defaultArguments;
    } else {
      return this.selectedNode.job.defaultArguments;
    }
  }

  pasteParam(obj: any, type: string): void {
    if (!this.copiedParamObjects.data) {
      return;
    }
    const arr = this.getPasteParam(obj[type], this.copiedParamObjects.data);
    if (arr.length > 0) {
      obj[type] = obj[type].filter((item) => {
        return !!item.name;
      });
      obj[type] = obj[type].concat(arr);
    }
    const arrList = this.getList(this.copiedParamObjects.type);
    if (this.copiedParamObjects.operation === 'CUT' && arrList && arrList.length > 0) {
      this.cutOperation();
      if (this.copiedParamObjects.type === 'arguments') {
        this.object.setOfCheckedArgu = new Set<string>();
        this.object.checked1 = false;
        this.object.indeterminate1 = false;
      } else if (this.copiedParamObjects.type === 'jobArguments') {
        this.object.setOfCheckedJobArgu = new Set<string>();
        this.object.checked2 = false;
        this.object.indeterminate2 = false;
      } else if (this.copiedParamObjects.type === 'env') {
        this.object.setOfCheckedEnv = new Set<string>();
        this.object.checked3 = false;
        this.object.indeterminate3 = false;
      } else if (this.copiedParamObjects.type === 'nodeArguments') {
        this.object.setOfCheckedNodeArgu = new Set<string>();
        this.object.checked4 = false;
        this.object.indeterminate4 = false;
      } else {
        this.object.setOfCheckedDefaultArgu = new Set<string>();
        this.object.checked5 = false;
        this.object.indeterminate5 = false;
      }
      this.copiedParamObjects = {};
      this.coreService.tabs._configuration.copiedParamObjects = this.copiedParamObjects;
      this.ref.markForCheck();
    }
  }

  /**
   * Function: To paste param fom one job param to another param list
   */
  private getPasteParam(sour, target): any {
    const temp = this.coreService.clone(target);
    if (sour) {
      for (let i = 0; i < sour.length; i++) {
        if (temp) {
          for (let j = 0; j < temp.length; j++) {
            if (sour[i].name === temp[j].name) {
              temp.splice(j, 1);
              break;
            }
          }
        }
      }
    }
    return temp;
  }

  openEditor(data: any): void {
    const modal = this.modal.create({
      nzTitle: undefined,
      nzContent: ValueEditorComponent,
      nzClassName: 'lg',
      nzAutofocus: null,
      nzData: {
        data: data.value
      },
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: false
    });
    modal.afterClose.subscribe(result => {
      if (result) {
        data.value = result;
        this.ref.markForCheck();
        this.saveToHistory();
      }
    });
  }

  onBlur(): void {
    if (this.error && this.selectedNode && this.selectedNode.obj) {
      this.obj.label = !this.selectedNode.obj.label;
      this.obj.agent = !this.selectedNode.job.agentName;
      this.obj.script = !this.selectedNode.job.executable.script && (this.selectedNode.job.executable.TYPE === 'ShellScriptExecutable' || this.selectedNode.job.executable.TYPE === 'JavaScript' || this.selectedNode.job.executable.TYPE === 'Python');
      this.obj.className = !this.selectedNode.job.executable.className && (this.selectedNode.job.executable.TYPE === 'InternalExecutable' || this.selectedNode.job.executable.TYPE === 'Java');
    } else {
      this.obj = {};
    }
    this.saveToHistory();
  }


  shouldShowAPIRequestButton(): boolean {
    const exec = this.selectedNode?.job?.executable;
    const className = exec?.className?.trim().toLowerCase();

    return (
      (exec?.internalType === 'Java' && exec?.TYPE === 'Java') ||
      (exec?.internalType === 'JITL' &&
        exec?.TYPE === 'InternalExecutable' &&
        className?.includes('com.sos.jitl.jobs.rest'))
    );
  }


  onBlurTree(value: string): void {
    $('.ant-select-tree-dropdown').hide();
    this.checkExpectNoticeExp(value);
  }

  checkExpectNoticeExp(name): void {
    this.isTreeShow = false;
    this.ref.markForCheck();
    if (name) {
      const doc = this.cm.codeEditor.getDoc();
      const cursor = doc.getCursor();
      const currentLine = this.cm.codeEditor.getLine(cursor.line);
      const isSpace = cursor.ch > 0 ? currentLine.substring(cursor.ch - 1, cursor.ch) == ' ' : true;

      let str = (!isSpace ? ' ' : '');
      let text = name;
      if (!currentLine.substring(0, cursor.ch).match(/##!include/)) {
        text = '##!include ' + name;
      }

      if (this.selectedNode.job.executable.TYPE == 'JavaScript' || this.selectedNode.job.executable.TYPE == 'Python') {
        if (!currentLine.substring(0, cursor.ch).match('//!include')) {
          text = '//!include ' + name;
        }
      } else {
        if (!currentLine.substring(0, cursor.ch).match(/##!include/)) {
          text = '##!include ' + name;
        }
      }

      str = str + text + ' ';
      doc.replaceRange(str, cursor);
      cursor.ch = cursor.ch + (text.length);

      this.cm.codeEditor.focus();
      doc.setCursor(cursor);
    }
  }

  onChangeJobResource(): void {
    if (!isEqual(JSON.stringify(this.selectedNode.job.jobResourceNames), JSON.stringify(this.jobresources.list))) {
      this.selectedNode.job.jobResourceNames = this.coreService.clone(this.jobresources.list);
    }
  }

  validateReturnCode(value, form): void {
    if (form.control['status'] === 'INVALID') {
      value[form.name] = '0';
    }
  }

  saveToHistory(): void {
    let flag1 = false;
    let flag2 = false;
    if (!isEqual(this.presentObj.obj, JSON.stringify(this.selectedNode.obj))) {
      flag1 = true;
    }
    if (!isEqual(this.presentObj.job, JSON.stringify(this.selectedNode.job))) {
      flag2 = true;
    }
    if (flag1 || flag2) {
      if (this.presentObj && !isEmpty(this.presentObj)) {
        if (this.history.past.length === 20) {
          this.history.past.pop();
        }
        this.history.past.unshift(JSON.stringify(this.presentObj));
        this.history.future = [];
      }
      if (flag1) {
        this.presentObj.obj = JSON.stringify(this.selectedNode.obj);
      }
      if (flag2) {
        this.presentObj.job = JSON.stringify(this.selectedNode.job);
      }
    }
  }

  checkString(data, type): void {
    if (data[type] && typeof data[type] == 'string') {
      const startChar = data[type].substring(0, 1);
      const endChar = data[type].substring(data[type].length - 1);
      if ((startChar === '\'' && endChar === '\'') || (startChar === '"' && endChar === '"')) {
        data[type] = data[type].substring(1, data[type].length - 1);
      }
    }
  }

  getJobInfo(): void {
    if (!this.isModal) {
      let flag = false;
      for (let i = 0; i < this.jobs.length; i++) {
        if (this.jobs[i].name === this.selectedNode.obj.jobName) {
          this.selectedNode.job = {...this.selectedNode.job, ...this.coreService.clone(this.jobs[i].value)};
          flag = true;
          break;
        }
      }
      if (!flag) {
        this.selectedNode.job = {jobName: this.selectedNode.obj.jobName};
      }
    }
    this.setJobProperties();
    this.reloadScript();
  }

  getJobTemplate(): void {
    if (this.selectedNode.job.jobTemplate && this.selectedNode.job.jobTemplate.hash) {
      this.coreService.post('job_template/state', {
        jobTemplate: this.selectedNode.job.jobTemplate
      }).subscribe({
        next: (res) => {
          this.state = res;
          this.ref.markForCheck();
        }
      })
    }
  }

  checkJobInfo(): void {
    if (!this.selectedNode.obj.jobName) {
      this.selectedNode.obj.jobName = 'job';
    }
    if (this.previousJobName === undefined) {
      this.previousJobName = 'job'
    }
    const obj = {
      path: this.workflowPath,
      jobName: this.previousJobName,
      newJobName: this.selectedNode.obj.jobName
    }
    this.coreService.post('inventory/workflow/tags/job/rename', obj).subscribe({
      next: () => {
      }, error: () => {
      }
    });
    this.selectedNode.obj.jobName = this.selectedNode.obj.jobName.trim();
    if (this.selectedNode.job.jobName !== this.selectedNode.obj.jobName) {
      this.selectedNode.job.jobName = this.selectedNode.obj.jobName;
      for (const i in this.jobs) {
        if (this.jobs[i] && this.jobs[i].name === this.selectedNode.obj.jobName) {
          this.selectedNode.job = {...this.selectedNode.job, ...this.coreService.clone(this.jobs[i].value)};
          break;
        }
      }
      this.setJobProperties();
    }
    if (!this.selectedNode.obj.label) {
      this.selectedNode.obj.label = this.selectedNode.obj.jobName;
    }
    this.saveToHistory();
    this.previousJobName = this.selectedNode.obj.jobName
  }

  checkJobLabel() {
    if (!this.selectedNode.obj.label) {
      this.selectedNode.obj.label = this.selectedNode.obj.jobName;
    }
  }

  addArgument(): void {

    const param = {
      name: '',
      value: ''
    };
    if (this.selectedNode.obj.defaultArguments) {
      if (!this.coreService.isLastEntryEmpty(this.selectedNode.obj.defaultArguments, 'name', '')) {
        this.selectedNode.obj.defaultArguments.push(param);
      }
    }
  }

  removeArgument(index): void {
    this.selectedNode.obj.defaultArguments.splice(index, 1);
    this.saveToHistory();
  }

  addJobArgument(): void {
    const param = {
      name: '',
      value: ''
    };
    if (this.selectedNode.job.executable.jobArguments) {
      if (!this.coreService.isLastEntryEmpty(this.selectedNode.job.executable.jobArguments, 'name', '')) {
        this.selectedNode.job.executable.jobArguments.push(param);
      }
    }
  }

  removeJobArgument(index): void {
    this.selectedNode.job.executable.jobArguments.splice(index, 1);
    this.saveToHistory();
  }

  addVariable(): void {
    const param = {
      name: '',
      value: ''
    };
    if (this.selectedNode.job.defaultArguments) {
      if (!this.coreService.isLastEntryEmpty(this.selectedNode.job.defaultArguments, 'name', '')) {
        this.selectedNode.job.defaultArguments.push(param);
      }
    }
  }

  removeVariable(index): void {
    this.selectedNode.job.defaultArguments.splice(index, 1);
    this.saveToHistory();
  }

  addArgu(): void {
    const param = {
      name: '',
      value: ''
    };

    if (this.selectedNode.job.executable.arguments) {
      if (!this.coreService.isLastEntryEmpty(this.selectedNode.job.executable.arguments, 'name', '')) {
        this.selectedNode.job.executable.arguments.push(param);
      }
    }
  }

  addAllArgu(): void {
    this.filteredOptions.forEach(item => {
      const data = this.selectedNode.job.executable.arguments.find(argu => item.name == argu.name);
      if (!data) {
        item.selected = true;
        this.selectedNode.job.executable.arguments.push({
          name: item.name,
          value: item.value.value,
          isRequired: item.value.isRequired
        });
      }
    })
  }

  removeArgu(name, index): void {
    this.selectedNode.job.executable.arguments.splice(index, 1);
    if (this.selectedNode.job.jobTemplate && this.selectedNode.job.jobTemplate.name && name) {
      const data = this.filteredOptions.find(item => item.name == name);
      if (data) {
        data.selected = false;
      }
    }
    this.saveToHistory();
  }

  addEnv(): void {
    const param = {
      name: '',
      value: ''
    };
    if (this.selectedNode.job.executable.env) {
      if (!this.coreService.isLastEntryEmpty(this.selectedNode.job.executable.env, 'name', 'isRequired')) {
        this.selectedNode.job.executable.env.push(param);
      }
    }
  }

  removeEnv(index): void {
    this.selectedNode.job.executable.env.splice(index, 1);
    this.saveToHistory();
  }

  isStringValid(data, form, list): void {
    if (form.invalid) {
      // data.name = '';
      // data.value = '';
    } else {
      let count = 0;
      if (list.length > 1) {
        for (let i in list) {
          if (list[i].name === data.name) {
            ++count;
          }
          if (count > 1) {
            form.control.setErrors({incorrect: true});
            break;
          }
        }
      }
    }
  }

  upperCase(env): void {
    if (env.name) {
      // env.name = env.name.toUpperCase();
      if (!env.value) {
        env.value = '$' + env.name.toLowerCase();
      }
    }
  }

  onChange(value: string): void {
    this.filteredOptions = [...this.filteredOptions.filter(option => option.name.toLowerCase().indexOf(value.toLowerCase()) === -1)];
  }

  onChangeTags(value: string): void {
    this.filteredOptions = this.allTags.filter(option => option.toLowerCase().indexOf(value.toLowerCase()) !== -1);
    this.filteredOptions = this.filteredOptions.filter((tag) => {
      return this.tags.indexOf(tag) == -1;
    })
  }

  private fetchAllJobTags() {
    this.coreService.post('tags/job', {}).subscribe({
      next: (res: any) => {
        this.allTags = res.tags;
        this.ref.markForCheck();
      }
    });
  }

  private fetchJobTags() {
    if (this.selectedNode.job.jobName) {
      const obj = {
        path: this.workflowPath,
        jobNames: [this.selectedNode.job.jobName]
      }
      this.coreService.post('inventory/workflow/tags/job', obj).subscribe({
        next: (res: any) => {
          this.tagsData = res.jobs;
          this.tags = this.tagsData.find(jobTag => jobTag.jobName === this.selectedNode.job.jobName)?.jobTags ?? [];
          this.ref.markForCheck();
        }
      });
    }
  }

  handleClose(removedTag: {}): void {
    this.tags = this.tags.filter(tag => tag !== removedTag);
    this.tagsData.forEach(jobTag => {
      if (jobTag.jobName === this.selectedNode.job.jobName) {
        jobTag.jobTags.pop(removedTag);
      }
    })
    const jobTagData = {tags: this.tags, jobName: this.selectedNode.job.jobName};
    this.jobTagsEvent.emit(jobTagData);
  }

  sliceTagName(tag: string): string {
    const isLongTag = tag.length > 20;
    return isLongTag ? `${tag.slice(0, 20)}...` : tag;
  }

  showInput(): void {
    this.inputVisible = true;
    this.filteredOptions = this.allTags;
    setTimeout(() => {
      this.inputElement?.nativeElement.focus();
    }, 10);
  }

  handleInputConfirm(): void {
    if (this.inputValue && this.tags.indexOf(this.inputValue) === -1 && this.workflowService.isValidTag(this.inputValue)) {
      this.tags = [...this.tags, this.inputValue];
      const jobTagData = {tags: this.tags, jobName: this.selectedNode.job.jobName};
      this.jobTagsEvent.emit(jobTagData);
      if (this.tagsData.length > 0) {
        this.tagsData.forEach(jobTag => {
          if (jobTag.jobName === this.selectedNode.job.jobName) {
            const finalTags = this.tags.filter(tag => !jobTag.jobTags.includes(tag));
            jobTag.jobTags = finalTags;
          }
        });
      } else {
        const newJobTag = {jobName: this.selectedNode.job.jobName, jobTags: this.tags};
        this.tagsData.push(newJobTag);
      }
    }
    this.inputValue = '';
    this.inputVisible = false;
  }


  selectArgu(name, argu): void {
    const data = this.filteredOptions.find(item => item.name == name);
    data.selected = true;
    argu.value = data.value.value;
    argu.isRequired = data.value.isRequired;
    this.saveToHistory();
  }

  valueWith = (data: { name: string }) => data.name;

  checkValue(argu): void {
    if (argu && argu.value && /\s+$/.test(argu.value)) {
      argu.value = argu.value.trim();
    }
  }

  onKeyPress($event, type): void {
    if (type === 'jobArgument') {
      if ($event.key === '$') {
        $event.preventDefault();
      }
    }
    if ($event.which === '13' || $event.which === 13) {
      type === 'default' ? this.addVariable() : type === 'jobArgument' ? this.addJobArgument() : type === 'node' ? this.addArgument() : this.addArgu();
      this.saveToHistory();
    }
  }

  onInputChange(event: Event, argument: any): void {
    const input = event.target as HTMLInputElement;
    const cursorPosition = input.selectionStart;

    if (input.value.includes('$')) {
      setTimeout(() => {
        this.ref.markForCheck();
        this.focusMentionInput(cursorPosition);
      }, 100);
    }
  }

  private focusMentionInput(cursorPosition: number): void {
    setTimeout(() => {
      const mentionInputs = document.querySelectorAll('input[nzMentionTrigger]');
      if (mentionInputs.length > 0) {
        const lastInput = mentionInputs[mentionInputs.length - 1] as HTMLInputElement;
        lastInput.focus();
        if (cursorPosition !== null) {
          lastInput.setSelectionRange(cursorPosition, cursorPosition);
        }

        setTimeout(() => {
          const keydownEvent = new KeyboardEvent('keydown', {
            key: '$',
            bubbles: true,
            cancelable: true
          });
          lastInput.dispatchEvent(keydownEvent);

          const inputEvent = new InputEvent('input', {
            bubbles: true,
            cancelable: true
          });
          lastInput.dispatchEvent(inputEvent);

          const keyupEvent = new KeyboardEvent('keyup', {
            key: '$',
            bubbles: true,
            cancelable: true
          });
          lastInput.dispatchEvent(keyupEvent);
        }, 10);
      }
    }, 0);
  }

  private init(): void {
    this.hasLicense = sessionStorage['hasLicense'] == 'true';
    this.copiedParamObjects = this.coreService.getConfigurationTab().copiedParamObjects;
    this.getJobInfo();
    this.getJobTemplate();
    this.selectedNode.obj.defaultArguments = this.coreService.convertObjectToArray(this.selectedNode.obj, 'defaultArguments');
    this.selectedNode.obj.defaultArguments.forEach((argu) => {
      this.coreService.loadExpressionRow(argu, 'V');
    });
    if (this.selectedNode.obj.defaultArguments && this.selectedNode.obj.defaultArguments.length === 0) {
      this.addArgument();
    }
    if (this.selectedNode.job.jobResourceNames && this.selectedNode.job.jobResourceNames.length > 0) {
      this.jobresources.list = this.coreService.clone(this.selectedNode.job.jobResourceNames);
    } else {
      this.jobresources.list = [];
    }

    this.onBlur();
    const dom = $('#agentId');
    let flag = false;
    if (document.activeElement === document.getElementById('agentId')) {
      dom.blur();
      flag = true;
    }
    if (this.selectedNode.job.subagentClusterId) {
      this.selectedNode.job.agentName1 = this.selectedNode.job.agentName;
      this.selectedNode.job.agentName = this.selectedNode.job.subagentClusterId;
      delete this.selectedNode.job.subagentClusterId;
    }
    if (flag) {
      setTimeout(() => {
        dom.focus();
      }, 500)
    }
    this.presentObj.obj = JSON.stringify(this.selectedNode.obj);
    this.presentObj.job = JSON.stringify(this.selectedNode.job);
    if (this.selectedNode.job.jobTemplate && this.selectedNode.job.jobTemplate.name) {
      this.getTemplateData();
    }
  }

  private setJobProperties(): void {
    if (!this.selectedNode.job.parallelism) {
      this.selectedNode.job.parallelism = 1;
    }
    if (!this.selectedNode.job.graceTimeout) {
      this.selectedNode.job.graceTimeout = 1;
    }
    if (!this.selectedNode.job.executable || !this.selectedNode.job.executable.TYPE) {
      this.selectedNode.job.executable = {
        TYPE: 'ShellScriptExecutable',
        script: '',
        login: {},
        env: []
      };
    }
    if (this.selectedNode.job.executable.TYPE === 'ScriptExecutable') {
      this.selectedNode.job.executable.TYPE = 'ShellScriptExecutable';
    }
    if (this.selectedNode.job.executable.TYPE === 'InternalExecutable') {
      if (this.selectedNode.job.executable.internalType === 'Java') {
        this.selectedNode.job.executable.TYPE = 'Java';
      } else if (this.selectedNode.job.executable.internalType === 'JavaScript_Graal') {
        this.selectedNode.job.executable.TYPE = 'JavaScript';
      } else if (this.selectedNode.job.executable.internalType === 'Python_Graal') {
        this.selectedNode.job.executable.TYPE = 'Python';
      }
    }
    if (this.hasLicense && (this.selectedNode.job.subagentClusterIdExpr || this.selectedNode.job.withSubagentClusterIdExpr)) {
      this.selectedNode.radio = 'expression';
      if (this.selectedNode.job.subagentClusterIdExpr) {
        this.selectedNode.job.subagentClusterIdExpr = this.coreService.toShownValue(this.selectedNode.job.subagentClusterIdExpr, 'V');
      }
    } else {
      this.selectedNode.radio = 'agent';
    }

    if (!this.selectedNode.job.executable.returnCodeMeaning) {
      this.selectedNode.job.executable.returnCodeMeaning = {
        success: '0'
      };
    }

    this.returnCodes.on = this.selectedNode.job.executable.returnCodeMeaning.failure ? 'failure' : 'success';
    if (this.selectedNode.job.executable.returnCodeMeaning.failure === 'none') {
      this.returnCodes.on = 'ignore';
    }

    if (!this.selectedNode.job.defaultArguments || isEmpty(this.selectedNode.job.defaultArguments)) {
      this.selectedNode.job.defaultArguments = [];
    } else {
      if (!isArray(this.selectedNode.job.defaultArguments)) {
        this.selectedNode.job.defaultArguments = this.coreService.convertObjectToArray(this.selectedNode.job, 'defaultArguments');
        this.selectedNode.job.defaultArguments.forEach((argu) => {
          this.coreService.loadExpressionRow(argu, 'V');
        });
      }
    }
    if (!this.selectedNode.job.executable.arguments || isEmpty(this.selectedNode.job.executable.arguments)) {
      this.selectedNode.job.executable.arguments = [];
    } else {
      if (!isArray(this.selectedNode.job.executable.arguments)) {
        this.selectedNode.job.executable.arguments = this.coreService.convertObjectToArray(this.selectedNode.job.executable, 'arguments');
        this.selectedNode.job.executable.arguments.forEach((argu) => {
          this.coreService.loadExpressionRow(argu, 'E');
        });
      }
    }

    if (!this.selectedNode.job.executable.jobArguments || isEmpty(this.selectedNode.job.executable.jobArguments)) {
      this.selectedNode.job.executable.jobArguments = [];
    } else {
      if (!isArray(this.selectedNode.job.executable.jobArguments)) {
        this.selectedNode.job.executable.jobArguments = this.coreService.convertObjectToArray(this.selectedNode.job.executable, 'jobArguments');
        this.selectedNode.job.executable.jobArguments.forEach((argu) => {
          this.coreService.loadExpressionRow(argu, 'E');
        });
      }
    }

    if (!this.selectedNode.job.executable.env || isEmpty(this.selectedNode.job.executable.env)) {
      this.selectedNode.job.executable.env = [];
    } else {
      if (!isArray(this.selectedNode.job.executable.env)) {
        this.selectedNode.job.executable.env = this.coreService.convertObjectToArray(this.selectedNode.job.executable, 'env');
        this.selectedNode.job.executable.env.forEach((env) => {
          this.coreService.loadExpressionRow(env, 'E');
        });
      }
    }

    if (!this.selectedNode.job.executable.login) {
      this.selectedNode.job.executable.login = {};
    }

    if (!this.selectedNode.job.notification) {
      this.selectedNode.job.notification = {
        mail: {}
      };
    } else if (!this.selectedNode.job.notification.mail) {
      this.selectedNode.job.notification.mail = {};
    }

    if (this.selectedNode.job.timeout) {
      this.selectedNode.job.timeout1 = this.workflowService.convertDurationToString(this.selectedNode.job.timeout);
    }
    if (this.selectedNode.job.graceTimeout) {
      this.selectedNode.job.graceTimeout1 = this.workflowService.convertDurationToString(this.selectedNode.job.graceTimeout);
    }
    if (this.selectedNode.job.defaultArguments && this.selectedNode.job.defaultArguments.length === 0) {
      this.addVariable();
    }
    if (this.selectedNode.job.executable.arguments && this.selectedNode.job.executable.arguments.length === 0) {
      this.addArgu();
    }
    if (this.selectedNode.job.executable.jobArguments && this.selectedNode.job.executable.jobArguments.length === 0) {
      this.addJobArgument();
    }
    if (this.selectedNode.job.executable.env && this.selectedNode.job.executable.env.length === 0) {
      this.addEnv();
    }
  }

  /**
   * Function: redo
   *
   * Redoes the last change.
   */
  redo(): void {
    if (this.history.future.length > 0) {
      this.history.past.unshift(JSON.stringify(this.presentObj));
      this.restoreData(this.history.future.shift());
    }
  }

  /**
   * Function: undo
   *
   * Undoes the last change.
   */
  undo(): void {
    if (this.history.past.length > 0) {
      this.history.future.unshift(JSON.stringify(this.presentObj));
      this.restoreData(this.history.past.shift());
    }
  }

  private restoreData(obj: any): void {
    obj = JSON.parse(obj);
    this.selectedNode.obj = JSON.parse(obj.obj);
    this.selectedNode.job = JSON.parse(obj.job);
    this.presentObj = {obj: obj.obj, job: obj.job};
    this.ref.markForCheck();
  }

  updateFromJobTemplate(): void {
    this.updateFromJobTemplateFn.emit(this.selectedNode)
  }

  encryptValue(argument, jobName, variableType) {
    let selectedAgent = [];
    selectedAgent = this.getSelectedAgentIds(jobName);
    setTimeout(() => {
      const argu = argument;
      const type = 'job';
      const modal = this.modal.create({
        nzTitle: undefined,
        nzContent: EncryptArgumentModalComponent,
        nzAutofocus: null,
        nzData: {
          argu,
          selectedAgent,
          type,
          controllerId: this.schedulerId
        },
        nzFooter: null,
        nzClosable: false,
        nzMaskClosable: false
      });
      modal.afterClose.subscribe(result => {
        if (result) {
          if (variableType === 'arguments') {
            const originalArgIndex = this.selectedNode.job.executable.arguments.findIndex(arg => arg.name === argument.name);
            if (originalArgIndex !== -1) {
              if (typeof this.selectedNode.job.executable.arguments[originalArgIndex].value === 'object') {
                this.selectedNode.job.executable.arguments[originalArgIndex].value.default = result.value.default;
              } else {
                this.selectedNode.job.executable.arguments[originalArgIndex].value = result.value;
              }
            }
          } else if (variableType === 'env') {
            const originalEnvIndex = this.selectedNode.job.executable.env.findIndex(env => env.name === argument.name);
            if (originalEnvIndex !== -1) {
              if (typeof this.selectedNode.job.executable.env[originalEnvIndex].value === 'object') {
                this.selectedNode.job.executable.env[originalEnvIndex].value.default = "'" + result.value.default + "'";
              } else {
                this.selectedNode.job.executable.env[originalEnvIndex].value = "'" + result.value + "'";
              }
            }
          } else if (variableType === 'jobArguments') {
            const originalEnvIndex = this.selectedNode.job.executable.jobArguments.findIndex(env => env.name === argument.name);
            if (originalEnvIndex !== -1) {
              if (typeof this.selectedNode.job.executable.jobArguments[originalEnvIndex].value === 'object') {
                this.selectedNode.job.executable.jobArguments[originalEnvIndex].value.default = result.value.default;
              } else {
                this.selectedNode.job.executable.jobArguments[originalEnvIndex].value = result.value;
              }
            }
          } else if (variableType === 'nodeArguments') {
            const originalEnvIndex = this.selectedNode.obj.defaultArguments.findIndex(env => env.name === argument.name);
            if (originalEnvIndex !== -1) {
              if (typeof this.selectedNode.obj.defaultArguments[originalEnvIndex].value === 'object') {
                this.selectedNode.obj.defaultArguments[originalEnvIndex].value.default = result.value.default;
              } else {
                this.selectedNode.obj.defaultArguments[originalEnvIndex].value = result.value;
              }
            }
          }
          this.updateVariableList();
        }
      });
    }, 1000);
  }


  getSelectedAgentIds(jobName): any[] {
    let selectedAgentIds = [];
    if (this.selectedNode.job.agentName1) {
      const agentController = {
        controllerId: this.schedulerId
      }
      this.coreService.post('agents/cluster', agentController).subscribe({
        next: (data: any) => {
          const cluster = data.subagentClusters.filter(cluster => cluster.subagentClusterId === this.selectedNode.job.agentName);
          if (cluster[0].subagentClusterId === this.selectedNode.job.agentName) {
            cluster[0].subagentIds.forEach(subagentId => {
              if (subagentId && subagentId.subagentId) {
                selectedAgentIds.push(subagentId.subagentId);
              }
            })
          }
          return selectedAgentIds;
        }
      });
    } else {
      const agentController = {
        controllerId: this.schedulerId
      }
      this.coreService.post('agents', agentController).subscribe({
        next: (data: any) => {
          const agent = data.agents.filter(agent => agent.agentName === this.selectedNode.job.agentName);
          if (agent && agent[0] && agent[0].agentId) {
            selectedAgentIds.push(agent[0].agentId);
          }
          return selectedAgentIds;
        },
        error: () => {
          return selectedAgentIds = [];
        }
      });
    }
    return selectedAgentIds = [];
  }

  toggleCheckbox(field: string, value: any): void {
    if (Array.isArray(value)) {
      this.checkboxObjects[field] = value.length > 0;
    } else {
      this.checkboxObjects[field] = !!value;
    }
  }

  deleteTag(tagName): void {
    const obj: any = {
      tags: [tagName]
    };
    if (this.preferences.auditLog) {
      const comments = {
        radio: 'predefined',
        type: 'Tag',
        operation: 'Delete',
        name: tagName
      };
      const modal = this.modal.create({
        nzTitle: undefined,
        nzContent: CommentModalComponent,
        nzClassName: 'lg',
        nzData: {
          comments,
        },
        nzFooter: null,
        nzClosable: false,
        nzMaskClosable: false
      });
      modal.afterClose.subscribe(result => {
        if (result) {
          obj.auditLog = {
            comment: result.comment,
            timeSpent: result.timeSpent,
            ticketLink: result.ticketLink
          };
          this._deleteTag(obj, tagName);
        }
      });
    } else {
      const modal = this.modal.create({
        nzTitle: undefined,
        nzContent: ConfirmModalComponent,
        nzData: {
          title: 'delete',
          message: 'deleteTag',
          type: 'Delete',
          objectName: tagName
        },
        nzFooter: null,
        nzClosable: false,
        nzMaskClosable: false
      });
      modal.afterClose.subscribe(result => {
        if (result) {
          this._deleteTag(obj, tagName);
        }
      });
    }
  }

  private _deleteTag(obj, tagName): void {
    const url = 'tags/job/delete';
    this.coreService.post(url, obj).subscribe(() => {
      this.tagsData.forEach(jobTag => {
        if (jobTag.jobName === this.selectedNode.job.jobName) {
          jobTag.jobTags = jobTag.jobTags.filter(tag => tag != tagName);
          const jobTagData = {tags: this.tags, jobName: this.selectedNode.job.jobName};
          this.jobTagsEvent.emit(jobTagData);
        }
      });
      this.ref.markForCheck();
    });
  }

  renameTag(tagName): void {
    let tagObj = {name: tagName};
    this.modal.create({
      nzTitle: undefined,
      nzContent: CreateTagModalComponent,
      nzAutofocus: null,
      nzData: {
        preferences: this.preferences,
        tag: tagObj,
        isRename: true,
        isJobTag: true
      },
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: false
    }).afterClose.subscribe((res) => {
      if (res) {
        this.tagsData.forEach(jobTag => {
          if (jobTag.jobName === this.selectedNode.job.jobName) {
            const index = jobTag.jobTags.findIndex(tag => tag === tagName);
            if (index !== -1) {
              jobTag.jobTags[index] = res;
            }
            const jobTagData = {tags: this.tags, jobName: this.selectedNode.job.jobName};
            this.jobTagsEvent.emit(jobTagData);
          }
        });
        this.ref.markForCheck();
      }
    });
  }

  onApiConfigSaved(config: any) {
    this.savedRequestConfig = config.request;

    if (this.selectedNode.job.executable.TYPE === 'InternalExecutable') {
      if (!this.selectedNode.job.executable.arguments) {
        this.selectedNode.job.executable.arguments = [];
      }

      const args = this.selectedNode.job.executable.arguments;
      if (config.baseUrl) {
        const urlArg = args.find(a => a.name === 'js7.api-server.url');
        if (urlArg) {
          urlArg.value = config.baseUrl;
        } else {
          args.push({
            name: 'js7.api-server.url',
            value: config.baseUrl
          });
        }
      }

      const requestArg = args.find(a => a.name === 'request');
      if (requestArg) {
        requestArg.value = config.request;
      } else {
        args.push({name: 'request', value: config.request});
      }

      if (config.return_variables && config.return_variables.length > 0) {
        const flattened = config.return_variables.map(m => ({
          name: m.name,
          path: Array.isArray(m.path) ? m.path[0] : m.path
        }));
        const returnVariablesJson = JSON.stringify(flattened, null, 2);

        const returnVarArg = args.find(a => a.name === 'return_variable');
        if (returnVarArg) {
          returnVarArg.value = returnVariablesJson;
        } else {
          args.push({name: 'return_variable', value: returnVariablesJson});
        }
      }
    }
    this.cleanEmptyArguments(this.selectedNode.job.executable);
    this.updateJobFromWizardJob(this.selectedNode.job);
  }

  private cleanEmptyArguments(job: any): void {
    if (Array.isArray(job.arguments)) {
      job.arguments = job.arguments.filter(arg =>
        arg.name?.trim() || arg.value?.trim()
      );
    }

    if (Array.isArray(job.jobArguments)) {
      job.jobArguments = job.jobArguments.filter(arg =>
        arg.name?.trim() || arg.value?.trim()
      );
    }

    if (Array.isArray(job.defaultArguments)) {
      job.defaultArguments = job.defaultArguments
        .filter(arg =>
          arg.name?.trim() || arg.value?.trim()
        );
    }

    if (Array.isArray(job.env)) {
      job.env = job.env.filter(arg =>
        arg.name?.trim() || arg.value?.trim()
      );
    }
  }

  close() {
    this.sideBar.isVisible = false;
  }

  helpPage(key?: string): void {
    if (key) {
      this.coreService.openHelpPage(key);
      return;
    }
    let param: string;
    switch (this.tabIndex) {
      case 0:
        param = 'configuration-inventory-workflow-job-properties';
        break;
      case 1:
        param = 'configuration-inventory-workflow-job-options';
        break;
      case 2:
        param = 'configuration-inventory-workflow-job-tags';
        break;
      case 3:
        param = 'configuration-inventory-workflow-job-node-properties';
        break;
      case 4:
        param = 'configuration-inventory-workflow-job-notifications';
        break;

      default:
        param = 'configuration-inventory-workflow-job-properties';
    }
    this.coreService.openHelpPage(param);
  }

  videoPage(key?: string) {
    if (key) {
      this.coreService.openVideoPage(key);
      return;
    }
    let param: string;
    switch (this.tabIndex) {
      case 0:
        param = 'job-properties';
        break;
      case 1:
        param = 'job-options';
        break;
      default:
        param = 'job-properties';
    }

    this.coreService.openVideoPage(param);
  }
}

@Component({
  standalone: false,
  selector: 'app-script-content',
  templateUrl: './script-editor.html'
})
export class ScriptEditorComponent {
  readonly modalData: any = inject(NZ_MODAL_DATA);
  script: any;

  scriptTree: any = [];
  isSkip = false;
  disabled = false;
  isTreeShow = false;
  dragEle: any;
  scriptObj = {
    data: ''
  };
  cmOption: any = {
    lineNumbers: true,
    autoRefresh: true,
    lineWrapping: true,
    matchBrackets: true,
    foldGutter: true,
    tabSize: 4,
    scrollbarStyle: 'simple',
    viewportMargin: Infinity,
    highlightSelectionMatches: {showToken: /\w/, annotateScrollbar: true},
    gutters: ["CodeEditor-linenumbers", "CodeEditor-foldgutter"]
  };
  @ViewChild('codeEditor', {static: false}) cm: any;

  constructor(private coreService: CoreService, public activeModal: NzModalRef, private dragDrop: DragDrop) {
  }

  ngOnInit(): void {
    this.script = this.modalData.script;
    this.scriptTree = this.modalData.scriptTree;
    this.disabled = this.modalData.disabled;
    this.isSkip = this.modalData.isSkip;
    this.cmOption.mode = this.modalData.mode;
    if (this.modalData.disabled) {
      this.cmOption.readOnly = true;
    }
    if (this.cmOption.mode === 'javascript') {
      this.cmOption.autoCloseBrackets = true;
    }
    this.cmOption.tabSize = this.modalData.tabSize;
    if (this.disabled) {
      this.cmOption.readOnly = true;
    }
  }

  ngAfterViewInit(): void {
    $('#resizable').resizable({
      resize: (e, x) => {
        const dom: any = document.getElementsByClassName('script-editor')[0];
        this.cm.codeEditor.setSize((x.size.width - 2), (x.size.height - 2));
        dom.style.setProperty('width', (x.size.width + 32) + 'px', 'important');
      }, stop: (e, x) => {
        localStorage['$SOS$SCRIPTWINDOWWIDTH'] = x.size.width;
        localStorage['$SOS$SCRIPTWINDOWHIGHT'] = x.size.height;
      }
    });

    setTimeout(() => {
      if (this.cm && this.cm.codeEditor) {
        if (localStorage['$SOS$SCRIPTWINDOWWIDTH']) {
          const wt = parseInt(localStorage['$SOS$SCRIPTWINDOWWIDTH'], 10);
          this.cm.codeEditor.setSize(wt - 2, (parseInt(localStorage['$SOS$SCRIPTWINDOWHIGHT'], 10) - 2));
          $('.ant-modal').css('cssText', 'width : ' + (wt + 32) + 'px !important');
        }
      }
    }, 100);

    const self = this;
    this.isTreeShow = false;
    setTimeout(() => {
      if (this.cm && this.cm.codeEditor) {
        setTimeout(() => {
          const doc = this.cm.codeEditor.getDoc();
          const cursor = doc.getCursor();
          doc.replaceRange(this.script, cursor);
          this.cm.codeEditor.focus();
          doc.setCursor(cursor);
        }, 400);
        this.cmOption.tabSize = parseInt(this.modalData.tabSize) || 4;
        this.cm.codeEditor.setOption("extraKeys", {
          "Shift-Ctrl-Space": "autocomplete",
          "Tab": (cm) => {
            let spaces = '';
            for (let i = 0; i < this.cmOption.tabSize; i++) {
              spaces += ' ';
            }
            cm.replaceSelection(spaces);
          },
          "Ctrl-Space": function (editor) {
            if (!self.isSkip) {
              const cursor = editor.getCursor();
              self.isTreeShow = true;
              setTimeout(() => {
                const dom = $('#show-tree-editor');
                dom?.css({
                  'opacity': '1',
                  'top': (cursor.line > 0 ? (cursor.line * 18.7) + 24 : 24) + 'px',
                  'left': '36px',
                  'width': 'calc(100% - 48px)'
                });
              }, 0)
            }
          }
        })
      } else {
      }
    }, 0);

    setTimeout(() => {
      const interval = setInterval(() => {
        const editorWrapper = document.querySelector('.CodeEditor');
        if (editorWrapper && editorWrapper.clientHeight > 0) {
          if (this.cm && this.cm.codeEditor) {
            this.cm.codeEditor.refresh();
          }
          clearInterval(interval);
        }
      }, 100);
    }, 200);
  }

  ngOnDestroy(): void {
    document.removeEventListener('keydown', this.handleKeyDown);
  }

  handleKeyDown = (event: KeyboardEvent): void => {
    if (event.shiftKey && event.altKey && event.code == 'F') {
      this.autoFormatCode(event);
    }
  }

  autoFormatCode(event: Event): void {
    event.preventDefault();
    const doc = this.cm?.codeEditor?.getDoc();
    if (!doc) return;
    const cursor = doc.getCursor();
    const originalText = doc.getValue();
    const start = doc.somethingSelected() ? doc.getCursor('start') : {line: 0, ch: 0};
    const end = doc.somethingSelected()
      ? doc.getCursor('end')
      : {line: doc.lineCount() - 1, ch: doc.getLine(doc.lineCount() - 1).length};

    const tabSize = this.cm.codeEditor.getOption('tabSize');
    const indentString = ' '.repeat(tabSize);

    let indentLevel = 0;
    let formattedCode = '';

    for (let line = start.line; line <= end.line; line++) {
      const currentLine = doc.getLine(line);

      // If the line contains ##!include, append it as-is and continue to the next iteration
      if (currentLine.includes('##!include')) {
        formattedCode += currentLine + '\n';
        continue;
      }

      const trimmedLine = currentLine.trim();

      if (trimmedLine.includes('}') || trimmedLine.includes('} else')) {
        indentLevel--;
      }

      // Only add the indent if the line is not empty
      if (trimmedLine.length > 0) {
        formattedCode += indentString.repeat(indentLevel) + trimmedLine + '\n';
      } else {
        formattedCode += '\n';
      }

      if (trimmedLine.includes('{') || trimmedLine.endsWith('{')) {
        indentLevel++;
      }
    }

    formattedCode = formattedCode.trimEnd(); // This will remove the trailing newline

    doc.replaceRange(formattedCode, start, end);

    const formattedText = doc.getValue();
    if (originalText !== formattedText) {
      this.scriptObj.data = formattedText;
    }

    this.cm.codeEditor.focus();
    doc.setCursor(cursor);
  }

  @HostListener('document:mousemove', ['$event'])
  onMouseMove(e): void {
    try {
      if (this.dragEle && e && e.target) {
        this.dragEle.disabled = !((e.target.getAttribute('class') === 'modal-header' || e.target.getAttribute('class') === 'drag-text'));
      }
    } catch (e) {
    }
  }

  onSubmit(): void {
    this.activeModal.close(this.scriptObj.data);
  }

  execCommand(type): void {
    this.cm.codeEditor.execCommand(type);
    this.coreService.updateReplaceText();
  }

  onBlur(value: string): void {
    $('.ant-select-tree-dropdown').hide();
    this.checkExpectNoticeExp(value);
  }

  checkExpectNoticeExp(name): void {
    this.isTreeShow = false;
    if (name) {
      const doc = this.cm.codeEditor.getDoc();
      const cursor = doc.getCursor(); // gets the line number in the cursor position
      const currentLine = this.cm.codeEditor.getLine(cursor.line);
      const isSpace = cursor.ch > 0 ? currentLine.substring(cursor.ch - 1, cursor.ch) == ' ' : true;

      let str = (!isSpace ? ' ' : '');
      let text = name;
      if (this.cmOption.mode == 'javascript' || this.cmOption.mode == 'python') {
        if (!currentLine.substring(0, cursor.ch).match('//!include')) {
          text = '//!include ' + name;
        }
      } else {
        if (!currentLine.substring(0, cursor.ch).match(/##!include/)) {
          text = '##!include ' + name;
        }
      }
      str = str + text + ' ';
      doc.replaceRange(str, cursor);
      cursor.ch = cursor.ch + (text.length);

      this.cm.codeEditor.focus();
      doc.setCursor(cursor);
    }
  }

}

@Component({
  standalone: false,
  selector: 'app-expression-content',
  templateUrl: './expression-editor.html'
})
export class ExpressionComponent {
  @Input() selectedNode: any;
  @Input() error: any;
  @Input() tabSize: any;
  @Input() isTooltipVisible: boolean;
  expression: any = {};
  operators = ['==', '!=', '<', '<=', '>', '>=', 'in', '&&', '||', '!'];
  functions = ['toNumber', 'toBoolean'];
  variablesOperators = ['matches', 'startWith', 'endsWith', 'contains'];
  varExam = 'variable ("aString", default="") matches ".*"';
  lastSelectOperator = '';

  cmOption: any = {
    autoRefresh: true,
    lineWrapping: true,
    tabSize: 4,
    scrollbarStyle: 'simple',
    highlightSelectionMatches: {showToken: /\w/, annotateScrollbar: true},
    mode: null
  };

  @ViewChild('codeEditor', {static: true}) cm;

  constructor() {
  }

  ngOnInit(): void {
    this.expression.type = 'returnCode';
    this.cmOption.tabSize = this.tabSize;
    this.change();
  }

  ngAfterViewInit(): void {
    setTimeout(() => {
      if (this.cm && this.cm.codeEditor) {
        let arr = this.selectedNode.obj.predicate?.split('\n') || [];
        const doc = this.cm.codeEditor.getDoc();
        const cursor = doc.getCursor();  // gets the line number in the cursor position
        doc.replaceRange('', cursor);
        cursor.line = arr.length > 0 ? arr.length - 1 : 0;
        cursor.ch = arr.length > 0 ? arr[arr.length - 1]?.length + 1 : 0;
        this.cm.codeEditor.focus();
        doc.setCursor(cursor);
      }
    }, 400);
  }

  generateExpression(type, operator): void {
    this.lastSelectOperator = operator;
    let setText;
    if (type == 'function') {
      setText = operator + '(EXPR)';
      if (operator === 'toNumber') {
        this.varExam = operator + '(variable ("NAME"))';
      } else if (operator === 'toBoolean') {
        this.varExam = operator + '(variable ("NAME"))';
      } else {
        this.varExam = 'variable("aString", default="").' + operator;
      }
    } else {
      if (operator) {
        setText = operator + ' ';
      } else {
        this.expression.type = type;
        setText = type;
        if (type === 'returnCode') {
          setText += ' ';
        } else {
          setText += '(\'NAME\')';
        }
      }
    }

    this.insertText(setText, this.cm.codeEditor.getDoc());
  }

  change(): void {
    this.error = !this.selectedNode.obj.predicate;
  }

  // Begin inputting of clicked text into editor
  private insertText(data, doc): void {
    const cursor = doc.getCursor(); // gets the line number in the cursor position
    doc.replaceRange(data, cursor);
    cursor.ch = cursor.ch + data.length;
    this.cm.codeEditor.focus();
    doc.setCursor(cursor);
  }
}

@Component({
  standalone: false,
  selector: 'app-change-impact-dialog',
  templateUrl: './change-impact-dialog.html',
})
export class ChangeImpactDialogComponent {
  readonly modalData: any = inject(NZ_MODAL_DATA);
  impactedSchedules: any
  obj: any;

  constructor(public activeModal: NzModalRef, public coreService: CoreService) {
  }

  ngOnInit(): void {
    this.obj = this.modalData.obj;
    this.getReferences();
  }

  private getReferences(): void {
    this.coreService.post('inventory/workflow/references', this.obj).subscribe({
      next: (res: any) => {
        this.impactedSchedules = res.schedules;
      }
    });
    setTimeout(() => {
      if (this.impactedSchedules) {
        this.draft()
      }
    }, 300)
  }

  draft(): void {
    const schedules = this.impactedSchedules.map(schedule => schedule.path);

    const sendRequest = (index: number) => {
      if (index >= schedules.length) {
        return;
      }

      this.coreService.post('inventory/read/configuration', {
        path: schedules[index],
        objectType: 'SCHEDULE'
      }).subscribe({
        next: (conf: any) => {
          const request: any = {
            configuration: conf.configuration,
            path: schedules[index],
            valid: 'false',
            objectType: 'SCHEDULE'
          };

          this.coreService.post('inventory/store', request).subscribe({
            next: (res: any) => {
              sendRequest(index + 1);
            },
            error: (err: any) => {
              sendRequest(index + 1);
            }
          });
        },
        error: (err: any) => {
          sendRequest(index + 1);
        }
      });
    };

    sendRequest(0);
  }
}

@Component({
  standalone: false,
  selector: 'app-history-log-dialog',
  templateUrl: './history-log-dialog.html',
})
export class HistoryLogDialogComponent {
  readonly modalData: any = inject(NZ_MODAL_DATA);
  schedulerIds: any = {};
  preferences: any = {};

  objectName: string = '';
  objectType: string[] = ['WORKFLOW'];

  currentPage = 1;
  entryPerPage = 10;
  filter: any = {};
  reverse = false;
  isLoaded = false;
  auditLogs: any = [];
  data = [];

  constructor(public activeModal: NzModalRef, private authService: AuthService, public coreService: CoreService, private orderPipe: OrderPipe) {
  }

  ngOnInit(): void {
    this.preferences = sessionStorage['preferences'] ? JSON.parse(sessionStorage['preferences']) : {};
    applySessionOrientation(this.preferences);   // orientation switched in the toolbar this session
    this.schedulerIds = this.authService.scheduleIds ? JSON.parse(this.authService.scheduleIds) : {};

    if (this.modalData.objectName) this.objectName = this.modalData.objectName;
    if (this.modalData.objectType) this.objectType = this.modalData.objectType;
    this.getHistoryLogs(null);
  }

  getHistoryLogs(date: string | null): void {
    this.isLoaded = false;
    let obj: any = {
      controllerId: '',
      limit: parseInt(this.preferences.maxAuditLogRecords, 10) || 5000,
      objectTypes: this.objectType,
      objectName: this.objectName,

    };
    this.coreService.post('audit_log', obj).subscribe({
      next: (res: any) => {
        res.auditLog = this.orderPipe.transform(res.auditLog, this.filter.sortBy, this.reverse);
        if (res.auditLog && res.auditLog.length === 0) {
          this.currentPage = 1;
        }
        this.auditLogs = res.auditLog;
        this.isLoaded = true;
      }, error: () => {
        this.data = [];
        this.isLoaded = true
      }
    });
  }

  pageIndexChange($event: number): void {
    this.currentPage = $event;
  }

  pageSizeChange($event: number): void {
    this.entryPerPage = $event;
  }

  trackByFn(index: number, el: any): number {
    return el.id || el.loginDate;
  }

  sort(propertyName: string): void {
    this.reverse = !this.reverse;
    this.filter.sortBy = propertyName;
    this.data = this.orderPipe.transform(this.data, this.filter.sortBy, this.reverse);
  }

  showDetail(auditLog: any): void {
    auditLog.show = true;
    if (!auditLog.isLoaded) {
      this.coreService.post('audit_log/details', {
        auditLogId: auditLog.id
      }).subscribe({
        next: (res: any) => {
          auditLog.details = res.auditLogDetails;
          auditLog.isLoaded = true;
        }, error: () => auditLog.isLoaded = true
      });
    }
  }

  cancel(): void {
    this.activeModal.destroy();
  }


}

@Component({
  standalone: false,
  selector: 'app-workflow',
  templateUrl: './workflow.component.html',
  styleUrls: ['./workflow.component.scss']
})
export class WorkflowComponent {
  isUserNotesEnabled = CoreService.isUserNotesEnabled();
  @Input() data: any;
  @Input() preferences: any;
  @Input() schedulerId: any;
  @Input() permission: any;
  @Input() copyObj: any;
  @Input() reload: any;
  @Input() isTrash: any;
  @Input() securityLevel: any;
  @Output() moreOptionsChange = new EventEmitter<boolean>();
  @ViewChild('codeEditor', {static: false}) cm;

  searchNode = {
    text: '',
    isVisible: false
  }
  jobResourcesTree = [];
  documentationTree = [];
  workflowTree = [];
  lockTree = [];
  boardTree = [];
  scriptTree = [];
  storedArguments = [];
  storedIndlArguments = [];
  configXml = './assets/mxgraph/config/diagrameditor.xml';
  editor: any;
  dummyXml: any;
  nodeMap = new Map();
  droppedCell: any;
  movedCells: any = [];
  isCellDragging = false;
  display = false;
  propertyPanelWidth: number;
  selectedNode: any;
  isDisplay: boolean;
  node: any;
  isReferencedBy: any;
  title = '';
  timeZone = '';
  dayOffset = '';
  documentationName = '';
  extraConfiguration: any = {};
  zones: any = [];
  jobs: any = [];
  jobResourceNames: any = [];
  forkListVariables: any = [];
  listOfParams: any = [];
  forkListVariableObj: any = {};
  orderPreparation: any = {};
  workflow: any = {};
  history = {past: [], present: '', future: [], type: 'new'};
  implicitSave = false;
  noSave = false;
  isLoading = true;
  isUpdate: boolean;
  isStore = false;
  // A store requested while another inventory/store was in flight; flushed when that one returns.
  _storeQueued = false;
  _pendingStoreFailure = false;
  error: boolean;
  cutCell: any = [];
  copyId: any = [];
  allNodes: any = [];
  tags: any = [];
  skipXMLToJSONConversion = false;
  // Synthetic background-rectangle cells drawn behind each Segment's content
  _segmentContainerCells: any[] = [];
  private _isDrawingSegmentContainers = false;
  // Draws Try/If/... scope tints in the background pane (never model cells)
  private blockScopeRenderer: BlockScopeRenderer | null = null;
  // Same scopes (tints and rails only) in the minimap's own graph
  private blockScopeMinimapRenderer: BlockScopeRenderer | null = null;
  private minimapOutline: any = null;

  /** New (indented) or old (classic) layout; toggled from the toolbar, remembered in this browser. */
  layoutMode: WorkflowLayoutMode = getWorkflowLayoutMode();

  /** Minimap visible? Toggled from the toolbar, remembered in this browser. */
  showMinimap: boolean = (() => {
    try {
      return sessionStorage.getItem('workflowShowMinimap') === '1';
    } catch (e) {
      return false;
    }
  })();
  objectType = InventoryObject.WORKFLOW;
  invalidMsg: string;
  inventoryConf: any;
  allowedDatatype = ['String', 'Number', 'Boolean', 'Final', 'List', 'Map'];
  variableDeclarations = {parameters: [], allowUndeclared: false};
  document = {name: ''};
  fullScreen = false;
  isSearchVisible = false;
  keyHandler: any;
  lastModified: any = '';
  hasLicense: boolean;
  allowUndeclaredVariables: boolean;
  isExpandVariable = true;
  isExpandReference = true;
  isExpandTag = true;
  showMoreAdvanceOptions = false;
  isLocalChange: string;
  positions: any;
  newPositions: any;
  blockPositionList: any;
  blockPositions: any;
  selectedCellId = '';
  sortingDirections: { [key: string]: 'asc' | 'desc' } = {};
  impactShown = false;
  tag: any;
  orderTags: any[] = [];
  allTags = [];
  filteredOptions: string[] = [];
  inputVisible = false;
  jobTags: any[] = [];
  inputValue = '';
  selectedJob: any
  workflowPath: any;
  subscription1: Subscription;
  subscription2: Subscription;
  subscription3: Subscription;
  isCopiedWorkflow = false;
  copiedWorkflowJobTags: any = {};
  lastSavedOrderPreparation: any = null;
  // JOC-2364: stored values of the workflow variables as loaded, kept outside the parameter objects so they never reach the JSON
  private storedVariableValues: any = {};
  modalWidth = 800;
  modalHeight = 600;
  @ViewChild('menu', {static: true}) menu: NzDropdownMenuComponent;
  @ViewChild('inputElement', {static: false}) inputElement?: ElementRef;

  private overlay = inject(Overlay);
  private positionBuilder = inject(OverlayPositionBuilder);
  private sanitizer = inject(DomSanitizer);
  private richTooltipRegistry = inject(RichTooltipRegistry);
  private _tooltipIdSeq = 0;

  constructor(public coreService: CoreService, private translate: TranslateService, private modal: NzModalService, public inventoryService: InventoryService,
              private toasterService: ToastrService, public workflowService: WorkflowService, private dataService: DataService, private message: NzMessageService,
              private nzContextMenuService: NzContextMenuService, private router: Router, private ref: ChangeDetectorRef) {
    this.hasLicense = sessionStorage['hasLicense'] == 'true';
    this.allowUndeclaredVariables = sessionStorage['allowUndeclaredVariables'] == 'true';
    this.subscription1 = dataService.reloadTree.subscribe(res => {
      if (res && !isEmpty(res)) {
        if (res.reloadTree && this.workflow.actual) {
          this.ref.markForCheck();
        } else if (res.saveObject && this.selectedNode) {
          if (res.saveObject.id || res.saveObject.objectType) {
            if ((res.saveObject.id && res.saveObject.id === this.data.id)
              || (res.saveObject.name === this.data.name && res.saveObject.path === this.data.path)) {
              this.initEditorConf(this.editor, false, true);
            }
          } else {

            this.initEditorConf(this.editor, false, true);
          }
        }
      }
    });
    this.subscription2 = dataService.eventAnnounced$.subscribe(res => {
      this.refresh(res);
    });
    this.subscription3 = this.dataService.noteUpdated$.subscribe((update: { objectName: string; objectType: string; action: string }) => {
      if (this.data?.name && update.objectType === this.objectType) {
        if (update.objectName === this.data.name && this.workflow?.hasNote) {
          this.workflow.hasNote.notified = false;
          this.ref.markForCheck();
        }
      }
    });

    coreService.getTimeZoneList((timezones) => {
      this.zones = timezones;
      this.ref.markForCheck();
    });
  }

  private static parseWorkflowJSON(result): void {
    if (result.jobs && !isEmpty(result.jobs)) {
      for (const x in result.jobs) {
        const v: any = result.jobs[x];
        if (v.executable.TYPE === 'ScriptExecutable') {
          result.jobs[x].executable.TYPE = 'ShellScriptExecutable';
        }
        result.jobs[x] = {
          agentName: v.agentName || v.agentId,
          subagentClusterId: v.subagentClusterId,
          subagentClusterIdExpr: v.subagentClusterIdExpr,
          withSubagentClusterIdExpr: v.withSubagentClusterIdExpr,
          executable: v.executable,
          defaultArguments: v.defaultArguments,
          jobResourceNames: v.jobResourceNames,
          jobClass: v.jobClass,
          title: v.title,
          documentationName: v.documentationName,
          admissionTimeScheme: v.admissionTimeScheme,
          skipIfNoAdmissionForOrderDay: v.skipIfNoAdmissionForOrderDay,
          killAtEndOfAdmissionPeriod: v.killAtEndOfAdmissionPeriod,
          returnCodeMeaning: v.returnCodeMeaning,
          logLevel: v.logLevel,
          criticality: v.criticality,
          timeout: v.timeout,
          graceTimeout: v.graceTimeout,
          failOnErrWritten: v.failOnErrWritten,
          warnOnErrWritten: v.warnOnErrWritten,
          warnIfShorter: v.warnIfShorter,
          warnIfLonger: v.warnIfLonger,
          notification: v.notification,
          parallelism: v.parallelism
        };
      }
    }
  }

  ngOnChanges(changes: SimpleChanges): void {
    this.workflowPath = (this.data.path + (this.data.path === '/' ? '' : '/') + this.data.name);
    if (changes['data']) {
      // A tooltip of the previous object must not stay on screen.
      WorkflowService.hideTooltip(this.editor ? this.editor.graph : null);
    }
    if (changes['copyObj'] && !changes['data']) {
      return;
    }
    if (changes['reload']) {
      if (changes['reload'].previousValue === true && changes['reload'].currentValue === false) {
        return;
      }
      if (this.reload) {
        this.selectedNode = null;
        if (!this.data.children) {
          this.init();
        }
        this.reload = false;
        return;
      }
    }
    if (this.workflow.actual) {
      this.saveCopyInstruction();
      this.saveJSON(false);
      this.selectedNode = null;
    }
    if (changes['data']) {
      this.showMoreAdvanceOptions = sessionStorage['popupShowMoreOptions'] !== null ? sessionStorage['popupShowMoreOptions'] === 'true' : (this.preferences?.showMoreOptions || false);
      if (changes['data'].currentValue?.copied) {
        this.isCopiedWorkflow = true;
        this.copiedWorkflowJobTags.copiedWorkflowPath = changes['data'].currentValue?.copied.path + '/' + changes['data'].currentValue?.copied.name
        if (this.copiedWorkflowJobTags.copiedWorkflowPath.startsWith('//')) {
          this.copiedWorkflowJobTags.copiedWorkflowPath = this.copiedWorkflowJobTags.copiedWorkflowPath.substring(1);
        }
        this.copiedWorkflowJobTags.newWorkflowPath = changes['data'].currentValue?.path + '/' + changes['data'].currentValue?.name
        if (this.copiedWorkflowJobTags.newWorkflowPath.startsWith('//')) {
          this.copiedWorkflowJobTags.newWorkflowPath = this.copiedWorkflowJobTags.newWorkflowPath.substring(1);
        }

      }
      if (this.data.type) {
        if (this.workflowTree.length > 0) {
          this.recursiveTreeUpdate(this.workflowTree);
        }
        this.init();
      } else {
        this.isLoading = false;
        this.workflow = {};
        this.jobs = [];
        this.title = '';
        this.timeZone = '';
        this.dayOffset = '';
        this.documentationName = '';
        this.jobResourceNames = [];
        this.orderPreparation = {};
        this.dummyXml = false;
        this.ref.markForCheck();
      }
    }
  }

  showMoreOptions(): void {
    this.showMoreAdvanceOptions = true;
    sessionStorage['popupShowMoreOptions'] = 'true';
    this.moreOptionsChange.emit(true);
  }

  hideMoreAdvanceOptions(): void {
    this.showMoreAdvanceOptions = false;
    sessionStorage['popupShowMoreOptions'] = 'false';
    this.moreOptionsChange.emit(false);
  }

  ngOnDestroy(): void {
    this.subscription1.unsubscribe();
    this.subscription2.unsubscribe();
    if (this.subscription3) {
      this.subscription3.unsubscribe();
    }
    if (this.data.type) {
      this.saveCopyInstruction();
      this.saveJSON(false);
    }
    try {
      if (this.blockScopeRenderer) {
        this.blockScopeRenderer.destroy();
        this.blockScopeRenderer = null;
      }
      if (this.blockScopeMinimapRenderer) {
        this.blockScopeMinimapRenderer.destroy();
        this.blockScopeMinimapRenderer = null;
      }
      if (this.editor) {
        this.editor.destroy();
        mxOutline.prototype.destroy();
        this.keyHandler.destroy();
        this.editor = null;
        $('.mxTooltip').css({visibility: 'hidden'})
      }
    } catch (e) {
      console.error(e);
    }
  }

  sortAscending(variable: any): void {
    const variableId = variable.id || variable.name;
    variable.value.listParameters.sort((a, b) => {
      if (a.name.startsWith('_') && b.name.startsWith('_')) return a.name > b.name ? 1 : -1;
      if (a.name.startsWith('_')) return -1;
      if (b.name.startsWith('_')) return 1;
      return a.name > b.name ? 1 : -1;
    });
    this.sortingDirections[variableId] = 'asc';
    this.updateOtherProperties('childvariable');
  }

  sortDescending(variable: any): void {
    const variableId = variable.id || variable.name;
    variable.value.listParameters.sort((a, b) => {
      if (a.name.startsWith('_') && b.name.startsWith('_')) return a.name < b.name ? 1 : -1;
      if (a.name.startsWith('_')) return 1;
      if (b.name.startsWith('_')) return -1;
      return a.name < b.name ? 1 : -1;
    });
    this.sortingDirections[variableId] = 'desc';
    this.updateOtherProperties('childvariable');
  }

  private refresh(args: { eventSnapshots: any[] }): void {
    if (args.eventSnapshots && args.eventSnapshots.length > 0) {
      for (let j = 0; j < args.eventSnapshots.length; j++) {
        if (args.eventSnapshots[j].path) {
          const path = this.data.path + (this.data.path === '/' ? '' : '/') + this.data.name;
          if ((args.eventSnapshots[j].eventType.match(/InventoryObjectUpdated/) || args.eventSnapshots[j].eventType.match(/ItemChanged/)) && args.eventSnapshots[j].objectType === this.objectType) {
            if (args.eventSnapshots[j].path === path) {
              if (this.isLocalChange !== this.workflow.path) {
                this.getWorkflowObject();
              } else {
                this.isLocalChange = '';
              }
            }
          } else if (args.eventSnapshots[j].eventType.match(/InventoryTreeUpdated/)) {
            this.initTreeObject(true);
          } else if (args.eventSnapshots[j].eventType.match(/InventoryTaggingUpdated/) && (path == args.eventSnapshots[j].path
            || this.data.name == args.eventSnapshots[j].path)) {
            this.fetchWorkflowTags(args.eventSnapshots[j].path);
          } else if (args.eventSnapshots[j].eventType.match(/InventoryNoteUpdated/) || args.eventSnapshots[j].eventType.match(/InventoryNoteAdded/) || args.eventSnapshots[j].eventType.match(/InventoryNoteDeleted/) && (path == args.eventSnapshots[j].path
            || this.data.name == args.eventSnapshots[j].path)) {
            this.getWorkflowObject();
          }
        }
      }
    }
  }

  private initTreeObject(flag = false): void {
    if (this.lockTree.length === 0 || flag) {
      this.coreService.post('tree', {
        controllerId: this.schedulerId,
        forInventory: true,
        types: [InventoryObject.LOCK]
      }).subscribe((res) => {
        this.lockTree = this.coreService.prepareTree(res, true);
        this.ref.markForCheck();
      });
    }
    if (this.workflowTree.length === 0 || flag) {
      this.coreService.post('tree', {
        controllerId: this.schedulerId,
        forInventory: true,
        types: [InventoryObject.WORKFLOW]
      }).subscribe((res) => {
        this.workflowTree = this.coreService.prepareTree(res, true);
        this.ref.markForCheck();
      });
    }
    if (this.boardTree.length === 0 || flag) {
      this.coreService.post('tree', {
        controllerId: this.schedulerId,
        forInventory: true,
        types: [InventoryObject.NOTICEBOARD]
      }).subscribe((res) => {
        this.boardTree = this.coreService.prepareTree(res, false);
        this.ref.markForCheck();
      });
    }
    if (this.scriptTree.length === 0 || flag) {
      this.coreService.post('tree', {
        controllerId: this.schedulerId,
        forInventory: true,
        types: [InventoryObject.INCLUDESCRIPT]
      }).subscribe((res) => {
        this.scriptTree = this.coreService.prepareTree(res, false);
        this.ref.markForCheck();
      });
    }
    if (this.jobResourcesTree.length === 0 || flag) {
      this.coreService.post('tree', {
        controllerId: this.schedulerId,
        forInventory: true,
        types: [InventoryObject.JOBRESOURCE]
      }).subscribe((res) => {
        this.jobResourcesTree = this.coreService.prepareTree(res, false);
        this.ref.markForCheck();
      });
    }
  }

  recursiveTreeUpdate(scr): void {
    function recursive(data): void {
      data.expanded = false;
      if (data.children && data.children.length > 0) {
        data.children = data.children.filter((item) => {
          if (item.children && item.children.length > 0) {
            recursive(item);
          }
          return !item.id;
        });
      }
    }

    recursive(scr[0]);
  }

  selectSearchNode(value, skip = false) {
    if (this.editor && this.editor.graph) {
      const graph = this.editor.graph;
      const model = graph.getModel();
      if (model.cells) {
        for (const prop in model.cells) {
          if (model.cells[prop].getAttribute('uuid') === value) {
            const cell = model.cells[prop];
            let state = this.editor.graph.view.getState(cell);
            const dom = $('#graph');
            dom.animate({
              scrollLeft: ((state.x - (state.width / 2))) - (dom.width() / 2),
              scrollTop: ((state.y - (state.height / 2)) - (dom.height() / 2))
            }, 200);
            graph.clearSelection();
            graph.setSelectionCell(cell);
            this.initEditorConf(this.editor, false, false, true);
            if (!skip) {
              this.searchNode = {text: '', isVisible: false};
              $('#searchTree input').blur();
              $('#workflowHeader').removeClass('hide-on-focus');
            }
            break;
          }
        }
      }
    }
  }

  @HostListener('window:click', ['$event'])
  onClick(event): void {
    this.searchNode.isVisible = true;
    setTimeout(() => {
      const dom = $('#searchTree');
      if (!dom.hasClass('ant-select-focused')) {
        if (event.target.id === 'search-container') {
          this.ref.markForCheck();
          dom.addClass('ant-select-focused');
        } else {
          $('#workflowHeader').removeClass('hide-on-focus');
        }
      }
    }, 10);
  }

  changeAgentSelection($event) {
    if ($event == 'expression') {
      this.selectedNode.obj.agentName2 = this.selectedNode.obj.agentName;
      if (this.selectedNode.obj && this.selectedNode.obj.agentName1) {
        this.selectedNode.obj.agentName = this.selectedNode.obj.agentName1;
        delete this.selectedNode.obj.agentName1;
      } else if (this.selectedNode.obj.agentName3) {
        this.selectedNode.obj.agentName = this.selectedNode.obj.agentName3;
        delete this.selectedNode.obj.agentName3;
      }
    } else {
      if (this.selectedNode.obj.agentName2) {
        this.selectedNode.obj.agentName1 = this.selectedNode.obj.agentName;
        this.selectedNode.obj.agentName = this.selectedNode.obj.agentName2;
      }
      if (!this.selectedNode.obj.agentName1 && this.selectedNode.obj.agentName) {
        this.selectedNode.obj.agentName3 = this.selectedNode.obj.agentName;
        delete this.selectedNode.obj.agentName;
      }
      delete this.selectedNode.obj.agentName2;
    }
  }

  propagateJobs(): void {
    if (this.selectedNode.type === 'ForkList') {
      this.updateForkListOrStickySubagentJobs(this.selectedNode, false, true);
    } else if (this.selectedNode.type === 'StickySubagent') {
      this.updateForkListOrStickySubagentJobs(this.selectedNode, true, true);
    }
  }

  recursiveUpdate(): void {
    $('#searchTree input').focus();
    $('#workflowHeader').addClass('hide-on-focus');
    const self = this;
    let nodes: any = {
      children: []
    };

    function recursive(json, obj) {
      if (json.instructions) {
        for (let x = 0; x < json.instructions.length; x++) {
          let child: any = {
            title: json.instructions[x].TYPE,
            key: json.instructions[x].uuid
          };
          if (json.instructions[x].jobName) {
            child.title += ' - ' + json.instructions[x].jobName;
          } else if (json.instructions[x].noticeBoardNames && json.instructions[x].noticeBoardNames.length > 0) {
            child.title += ' - ' + (json.instructions[x].TYPE === 'PostNotices' ? json.instructions[x].noticeBoardNames.join(',') : json.instructions[x].noticeBoardNames);
          } else if (json.instructions[x].demands && json.instructions[x].demands.length > 0) {
            child.title += ' - ' + json.instructions[x].demands[0].lockName;
          }
          if (json.instructions[x].label) {
            child.title += ' (' + json.instructions[x].label + ')';
          }
          if (!self.workflowService.isInstructionCollapsible(json.instructions[x].TYPE)) {
            child.isLeaf = true;
          } else {
            child.children = [];
          }
          obj.children.push(child);

          if (json.instructions[x].TYPE === 'Fork') {
            if (json.instructions[x].branches) {
              for (let i = 0; i < json.instructions[x].branches.length; i++) {
                if (json.instructions[x].branches[i].instructions) {
                  let obj1 = {
                    title: 'branch - ' + json.instructions[x].branches[i].id,
                    disabled: true,
                    key: json.instructions[x].uuid + json.instructions[x].branches[i].id,
                    children: []
                  };
                  child.children.push(obj1);
                  recursive(json.instructions[x].branches[i], obj1);
                }
              }
            }
          }

          if (json.instructions[x].instructions) {
            recursive(json.instructions[x], child);
          }

          if (json.instructions[x].then && json.instructions[x].then.instructions) {
            recursive(json.instructions[x].then, child);
          }
          if (json.instructions[x].else && json.instructions[x].else.instructions) {
            let obj = {title: "Else", disabled: true, key: json.instructions[x].uuid + 'else', children: []};
            child.children.push(obj);
            recursive(json.instructions[x].else, obj);
          }
          if (json.instructions[x].catch && json.instructions[x].catch.instructions) {
            let obj = {title: "Catch", disabled: true, key: json.instructions[x].uuid + 'catch', children: []};
            child.children.push(obj);
            recursive(json.instructions[x].catch, obj);
          }
        }
      }
    }

    recursive(this.workflow.configuration, nodes);
    self.allNodes = nodes.children;
  }

  /**
   * Constructs a new application (returns an mxEditor instance)
   */
  createEditor(cb): void {
    let editor = null;
    const self = this;
    try {
      if (!mxClient.isBrowserSupported()) {
        mxUtils.error('Browser is not supported!', 200, false);
      } else {
        const xhr = mxUtils.load(this.configXml);
        xhr.request.onreadystatechange = function () {
          if (this.readyState === this.DONE) {
            const node = xhr.getDocumentElement();
            if (self.editor) {
              // The previous editor is replaced; its tooltip must not outlive it.
              WorkflowService.discardTooltip(self.editor.graph);
            }
            editor = new mxEditor(node);
            self.editor = editor;
            new mxRubberband(editor.graph);
            self.installToolbarClearance(editor.graph);
            self.initEditorConf(editor, false, false);
            self.workflowService.init(!(self.preferences.theme === 'light' || self.preferences.theme === 'lighter' || self.preferences.theme === 'sandstone' || self.preferences.theme === 'violet' || !self.preferences.theme) ? 'dark' : 'light', editor.graph);
            const outln = document.getElementById('outlineContainer');
            outln.innerHTML = '';
            mxOutline.prototype.minScale = 0.001;
            mxOutline.prototype.enabled = true;
            const outline = new mxOutline(editor.graph, outln);
            self.minimapOutline = outline;
            if (self.blockScopeRenderer) {
              self.blockScopeRenderer.destroy();
            }
            if (self.blockScopeMinimapRenderer) {
              self.blockScopeMinimapRenderer.destroy();
              self.blockScopeMinimapRenderer = null;
            }
            if (outline && outline.outline) {
              self.blockScopeMinimapRenderer = new BlockScopeRenderer(outline.outline, {
                getPreferences: () => self.preferences,
                getNodeMap: () => self.nodeMap,
                minimap: true
              });
              self.blockScopeMinimapRenderer.install();
            }
            self.blockScopeRenderer = new BlockScopeRenderer(editor.graph, {
              getPreferences: () => self.preferences,
              getNodeMap: () => self.nodeMap
            });
            self.blockScopeRenderer.install();
            cb();
          }
        };
      }
    } catch (e) {
      // Shows an error message if the editor cannot start
      mxUtils.alert('Cannot start application: ' + e.message);
      console.error(e);
      cb();
    }
  }

  private saveCopyInstruction(): void {
    this.cutCell = [];
    if (this.copyId.length > 0) {
      this.inventoryConf.copiedInstuctionObject = [];
      this.copyId.forEach(id => {
        let obj = this.getObject(this.workflow.configuration, id);
        if (obj.TYPE) {
          if (obj.TYPE === 'Job') {
            for (let i in this.jobs) {
              if (this.jobs[i] && this.jobs[i].name === obj.jobName) {
                obj.jobObject = this.jobs[i].value;
                break;
              }
            }
          }
          delete obj.id;
          delete obj.uuid;
          if (this.workflowService.isInstructionCollapsible(obj.TYPE)) {
            this.getJobsArray(obj);
          }
          if (obj.jobName) {
            this.fetchJobTags([obj.jobName], this.workflowPath, (copiedTagsData) => {
              const copiedJobTags = copiedTagsData.find(jobTag => jobTag.jobName === obj.jobName)?.jobTags ?? [];
              obj.jobTags = copiedJobTags;
            });
          }
          this.inventoryConf.copiedInstuctionObject.push(obj);
        }
      });
      this.copyId = [];
    }
  }

  private fetchJobTags(jobName, path, callback: (jobTags: any[]) => void): void {
    const obj = {
      path: path,
      jobNames: jobName
    };
    this.coreService.post('inventory/workflow/tags/job', obj).subscribe({
      next: (res: any) => {
        const copiedTagsData = res.jobs;
        callback(copiedTagsData);
      }
    });
  }

  private fetchCopiedWorkflowTags(jobName, path, callback: (workflowTags: any[]) => void): void {
    const obj = {
      path: path,
    };
    this.coreService.post('inventory/workflow/tags', obj).subscribe({
      next: (res: any) => {
        const copiedTagsData = res.tags;
        callback(copiedTagsData);
      }
    });
  }

  private getJobsArray(obj): void {
    obj.jobs = [];
    const self = this;

    function recursive(json: any) {
      if (json.instructions) {
        for (let x = 0; x < json.instructions.length; x++) {
          if (json.instructions[x].TYPE === 'Job') {

            for (const i in self.jobs) {
              if (self.jobs[i] && self.jobs[i].name === json.instructions[x].jobName) {
                obj.jobs.push({name: json.instructions[x].jobName, value: self.jobs[i].value});
                break;
              }
            }
          }
          if (json.instructions[x].instructions) {
            recursive(json.instructions[x]);
          }
          if (json.instructions[x].catch) {
            if (json.instructions[x].catch.instructions && json.instructions[x].catch.instructions.length > 0) {
              recursive(json.instructions[x].catch);
            }
          }
          if (json.instructions[x].then) {
            if (json.instructions[x].then.instructions) {
              recursive(json.instructions[x].then);
            }
          }
          if (json.instructions[x].else) {
            if (json.instructions[x].else.instructions) {
              recursive(json.instructions[x].else);
            }
          }
          if (json.instructions[x].branches) {
            json.instructions[x].branches = json.instructions[x].branches.filter((branch: any) => {
              return (branch.instructions && branch.instructions.length > 0);
            });
            if (json.instructions[x].branches.length > 0) {
              for (let i = 0; i < json.instructions[x].branches.length; i++) {
                if (json.instructions[x].branches[i]) {
                  recursive(json.instructions[x].branches[i]);
                }
              }
            }
          }
        }
      } else {
        if (json.catch) {
          if (json.catch.instructions && json.catch.instructions.length > 0) {
            recursive(json.catch);
          }
        }
        if (json.then) {
          if (json.then.instructions) {
            recursive(json.then);
          }
        }
        if (json.else) {
          if (json.else.instructions) {
            recursive(json.else);
          }
        }
        if (json.branches) {
          json.branches = json.branches.filter((branch: any) => {
            return (branch.instructions && branch.instructions.length > 0);
          });
          if (json.branches.length > 0) {
            for (let i = 0; i < json.branches.length; i++) {
              if (json.branches[i]) {
                recursive(json.branches[i]);
              }
            }
          }
        }
      }
    }

    recursive(obj);
  }

  /**
   * Toolbar: switch between the new indented layout and the old (classic)
   * hierarchical layout. The workflow is redrawn from scratch, so nothing of
   * the other layout (arrow bends, label positions) is left over.
   */
  toggleLayoutMode(): void {
    this.closeMenu();
    this.layoutMode = this.layoutMode === 'classic' ? 'indented' : 'classic';
    setWorkflowLayoutMode(this.layoutMode);
    const graph = this.editor ? this.editor.graph : null;
    if (!graph) {
      return;
    }
    // Only the layout changes: the cells already in the graph are laid out
    // again. The workflow (JSON) is not rebuilt, converted or stored (no
    // updateXMLJSON / convertTryToRetry / storeJSON), exactly like folding.
    graph.getModel().beginUpdate();
    try {
      WorkflowService.resetEdgeLayout(graph);
      WorkflowService.executeLayout(graph, this.preferences);
    } finally {
      graph.getModel().endUpdate();
    }
    this.drawSegmentContainers(graph);
  }

  /** For the toolbar button: is the flow currently left-to-right? */
  get horizontalFlow(): boolean {
    return this.isHorizontalFlow();
  }

  /**
   * Toolbar: switch between top-to-bottom and left-to-right for this session
   * (the profile setting stays the default for new sessions). Only the view
   * changes: the graph is laid out again, the workflow is not touched.
   */
  toggleOrientation(): void {
    this.closeMenu();
    setSessionFlowDirection(this.isHorizontalFlow() ? 'vertical' : 'horizontal');
    applySessionOrientation(this.preferences);
    const graph = this.editor ? this.editor.graph : null;
    if (!graph) {
      return;
    }
    graph.getModel().beginUpdate();
    try {
      WorkflowService.resetEdgeLayout(graph);
      WorkflowService.executeLayout(graph, this.preferences);
    } finally {
      graph.getModel().endUpdate();
    }
    this.drawSegmentContainers(graph);
    this.checkGraphHeight();   // minimap: strip below (left-right) or column (top-down)
    setTimeout(() => {
      this.workflowService.center(graph);
    }, 200);
  }

  /**
   * The start of the block a closer (Try-End, If-End, Join, ...) belongs to:
   * from nodeMap (opener id -> closer id, as the editor uses it to select both),
   * else from the closer's targetId (set by createWorkflow). null if unknown.
   */
  private findBlockOpener(graph: any, closer: any): any {
    const model = graph.getModel();
    if (this.nodeMap) {
      for (const [openerId, closerId] of this.nodeMap) {
        if (String(closerId) === String(closer.id)) {
          const opener = model.getCell(openerId);
          if (opener) {
            return opener;
          }
        }
      }
    }
    const targetId = closer.value && closer.value.getAttribute ? closer.value.getAttribute('targetId') : null;
    return targetId ? model.getCell(targetId) : null;
  }

  /** Toolbar: hide / show the minimap. The graph takes over its space while hidden. */
  toggleMinimap(): void {
    this.closeMenu();
    this.showMinimap = !this.showMinimap;
    try {
      sessionStorage.setItem('workflowShowMinimap', this.showMinimap ? '1' : '0');
    } catch (e) {
      // storage unavailable: the choice lasts for this session only
    }
    this.checkGraphHeight(true);   // keep the view where it is
  }

  zoomIn(): void {
    this.closeMenu();
    if (this.editor && this.editor.graph) {
      this.editor.graph.zoomIn();
    }
  }

  zoomOut(): void {
    this.closeMenu();
    if (this.editor && this.editor.graph) {
      this.editor.graph.zoomOut();
    }
  }

  actual(): void {
    this.closeMenu();
    if (this.editor && this.editor.graph) {
      this.editor.graph.zoomActual();
      this.workflowService.center(this.editor.graph);
    }
  }

  fit(): void {
    this.closeMenu();
    if (this.editor && this.editor.graph) {
      this.editor.graph.fit();
      this.editor.graph.center(true, true, 0.5, 0.1);
    }
  }

  copyArguments(): void {
    let storedData = sessionStorage.getItem('$SOS$copiedArgument') ? JSON.parse(sessionStorage.getItem('$SOS$copiedArgument')) : [];
    storedData.push(JSON.stringify(this.variableDeclarations.parameters));
    if (storedData.length > 20) {
      storedData.shift();
    }
    sessionStorage.setItem('$SOS$copiedArgument', JSON.stringify(storedData));
    this.coreService.showCopyMessage(this.message);
    this.fetchClipboard();
  }

  copyIndlArguments(index): void {
    let newData = JSON.stringify(this.variableDeclarations.parameters[index]);
    this.storedArguments = sessionStorage.getItem('$SOS$copiedArgument') ? JSON.parse(sessionStorage.getItem('$SOS$copiedArgument')) : [];
    this.storedArguments.push(newData);
    if (this.storedArguments.length > 20) {
      this.storedArguments.shift();
    }

    sessionStorage.setItem('$SOS$copiedArgument', JSON.stringify(this.storedArguments));
    sessionStorage.setItem('$SOS$copiedArgument', JSON.stringify([newData]));
    this.coreService.showCopyMessage(this.message);
    this.fetchIndlClipboard();
  }


  handlePaste(data) {
    if (!data || data.type) {
      data = this.storedArguments[0];
    }
    if (data && typeof data == 'string') {
      const clipboardDataArray = JSON.parse(data);
      if (Array.isArray(clipboardDataArray)) {
        clipboardDataArray.forEach(arg => {
          let flag = true;
          for (let i in this.variableDeclarations.parameters) {
            if (arg.name === this.variableDeclarations.parameters[i].name) {
              flag = false;
            }
          }
          if (flag) {
            this.variableDeclarations.parameters.push(arg);
          }
        });
      } else {
        const existingParameter = this.variableDeclarations.parameters.find(
          parameter => parameter.name === clipboardDataArray.name
        );

        if (existingParameter) {
          if (clipboardDataArray.value) {
            existingParameter.value = clipboardDataArray.value;


            if (clipboardDataArray.value.type === 'List' || clipboardDataArray.value.type === 'Map') {

              existingParameter.value.listParameters = clipboardDataArray.value.listParameters;
            }
          }
        } else {
          this.variableDeclarations.parameters.push(clipboardDataArray);
        }
      }
      this.updateOtherProperties('variable');
    }
  }


  handleIndlPaste(): void {
    let data = this.storedArguments[this.storedArguments.length - 1];

    if (data && typeof data === 'string') {
      const clipboardDataArray = JSON.parse(data);

      if (Array.isArray(clipboardDataArray)) {
        clipboardDataArray.forEach(arg => {
          let flag = true;
          for (let i in this.variableDeclarations.parameters) {
            if (arg.name === this.variableDeclarations.parameters[i].name) {
              flag = false;
            }
          }
          if (flag) {
            const newArg = JSON.parse(JSON.stringify(arg));
            this.variableDeclarations.parameters.push(newArg);
          }
        });
      } else {
        const existingParameter = this.variableDeclarations.parameters.find(
          parameter => parameter.name === clipboardDataArray.name
        );

        if (existingParameter) {
          if (clipboardDataArray.value) {
            existingParameter.value = JSON.parse(JSON.stringify(clipboardDataArray.value));

            if (clipboardDataArray.value.type === 'List' || clipboardDataArray.value.type === 'Map') {
              this.variableDeclarations.parameters.push(JSON.parse(JSON.stringify(clipboardDataArray)));
            }
          }
        } else {
          this.variableDeclarations.parameters.push(JSON.parse(JSON.stringify(clipboardDataArray)));
        }
      }

      this.updateOtherProperties('variable');
    }
  }


  removeClipboard(): void {
    this.storedArguments = [];
    sessionStorage.removeItem('$SOS$copiedArgument');
  }

  fetchClipboard(): void {
    this.storedArguments = sessionStorage.getItem('$SOS$copiedArgument') ? JSON.parse(sessionStorage.getItem('$SOS$copiedArgument')) : [];
  }

  fetchIndlClipboard(): void {
    this.storedIndlArguments = sessionStorage.getItem('$SOS$copiedIndlDeclaredArgument') ? JSON.parse(sessionStorage.getItem('$SOS$copiedIndlDeclaredArgument')) : [];
  }

  fitToScreen(): void {
    this.fullScreen = !this.fullScreen;
  }

  selectSubagentCluster(cluster): void {
    if (cluster) {
      this.selectedNode.obj.agentName1 = cluster.title;
    } else {
      delete this.selectedNode.obj.agentName1;
    }
  }

  /**
   * Function: redo
   *
   * Redoes the last change.
   */
  redo(): void {
    // use first future state as next present ...
    if (this.history.future.length > 0) {
      let next = this.history.future[0];
      // ... and remove from future
      const newFuture = this.history.future.slice(1);
      this.history = {
        // push present into past for undo
        past: [this.history.present, ...this.history.past],
        present: next,
        future: newFuture,
        type: 'redo'
      };
      next = JSON.parse(next);
      this.updateWorkflowJSONObj(next);
      if (!this.reloadWorkflow(next)) {
        this.storeRestoredState();
      }
    }
  }

  /**
   * Function: undo
   *
   * Undoes the last change.
   */
  undo(): void {
    // use first past state as next present ...
    if (this.history.past.length > 0) {
      let previous = this.history.past[0];
      // ... and remove from past
      const newPast = this.history.past.slice(1);
      this.history = {
        past: newPast,
        present: previous,
        // push present into future for redo
        future: [this.history.present, ...this.history.future],
        type: 'undo'
      };
      previous = JSON.parse(previous);
      this.updateWorkflowJSONObj(previous);
      if (!this.reloadWorkflow(previous)) {
        this.storeRestoredState();
      }
    }
  }

  // Undo/redo that leaves the instructions unchanged doesn't rebuild the graph, so no auto-save
  // follows: store the restored state here. history.type is still 'undo'/'redo', so storeData()
  // persists it without recording a new history step.
  private storeRestoredState(): void {
    const data = this.coreService.clone(this.workflow.configuration);
    this.modifyJSON(data, false, false);
    if (this.isStore) {
      this._storeQueued = true;
    } else {
      this.isStore = true;
      this.storeData(data);
    }
  }

  private updateWorkflowJSONObj(data): void {
    if (data.orderPreparation) {
      this.orderPreparation = data.orderPreparation;
      this.updateOrderPreparation();
    }
    this.extraConfiguration = {
      title: data.title,
      timeZone: data.timeZone,
      dayOffset: data.dayOffset || '',
      documentationName: data.documentationName,
      jobResourceNames: data.jobResourceNames,
    };
    // extendJsonObj() builds the stored JSON from these fields, not from extraConfiguration.
    this.title = data.title || '';
    this.timeZone = data.timeZone || '';
    this.dayOffset = data.dayOffset || '';
    this.documentationName = data.documentationName;
    this.jobResourceNames = data.jobResourceNames ? this.coreService.clone(data.jobResourceNames) : data.jobResourceNames;
    delete data.title;
    delete data.timeZone;
    delete data.dayOffset;
    delete data.orderPreparation;
    delete data.documentationName;
    delete data.jobResourceNames;
    this.ref.markForCheck();
  }

  expandAll(): void {
    if (this.editor.graph.isEnabled()) {
      const cells = this.editor.graph.getChildVertices();
      this.editor.graph.foldCells(false, true, cells, null, null);
    }
  }

  collapseAll(): void {
    if (this.editor.graph.isEnabled()) {
      const cells = this.editor.graph.getChildVertices();
      this.editor.graph.foldCells(true, true, cells, null, null);
    }
  }

  updateFromJobTemplate(data): void {
    this.modal.create({
      nzTitle: undefined,
      nzContent: UpdateJobTemplatesComponent,
      nzClassName: 'lg',
      nzAutofocus: null,
      nzData: {
        preferences: this.preferences,
        job: {
          jobName: data.cell.getAttribute('jobName'),
          workflowPath: (this.data.path + (this.data.path === '/' ? '' : '/') + this.data.name)
        }
      },
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: false
    }).afterClose.subscribe((result: any) => {
      if (result) {
        if (result.value.state && result.value.state._text !== 'UPTODATE') {
          // this.init();
          this.selectedNode = null;
          this.ref.markForCheck();
          this.getWorkflowObject();
        }
      }
    });
  }

  makeJobTemplate(data): void {
    const modal = this.modal.create({
      nzTitle: undefined,
      nzContent: CreateObjectModalComponent,
      nzAutofocus: null,
      nzData: {
        preferences: this.preferences,
        allowPath: true,
        obj: {
          type: InventoryObject.JOBTEMPLATE,
          path: this.data.path
        },
      },
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: false
    });
    modal.afterClose.subscribe((result: any) => {
      if (result) {
        const request: any = {
          objectType: InventoryObject.JOBTEMPLATE,
          path: result.path,
          configuration: {}
        };
        if (result.comments.comment) {
          request.auditLog = {
            comment: result.comments.comment,
            timeSpent: result.comments.timeSpent,
            ticketLink: result.comments.ticketLink
          }
        }
        let job = this.coreService.clone(data.job);
        if (!job.executable) {

        } else {
          if (job.executable.TYPE === 'ShellScriptExecutable') {
            if (data.cell) {
              let parameters = data.cell.getAttribute('defaultArguments')
              if (parameters) {
                job.parameters = JSON.parse(parameters)
              }
            } else {
              job.parameters = data.obj.defaultArguments;
            }
          } else {
            job.parameters = job.executable.arguments;
          }
          if (job.parameters) {
            job.arguments = {};
            for (let i in job.parameters) {
              job.arguments[i] = {
                type: (job.parameters[i] == 'true' || job.parameters[i] == 'false') ? 'Boolean' :
                  (/^\d+$/.test(job.parameters[i])) ? 'Number' : 'String',
                default: job.parameters[i]
              }
            }
          }
          delete job.parameters;
          delete job.jobName;
          if (
            request.objectType === "JOBTEMPLATE" &&
            job?.executable?.arguments
          ) {
            delete job?.executable.arguments;
          }
          request.configuration = job;
          if (!request?.configuration?.arguments) {
            request.configuration.arguments = {}
          }
          this.coreService.post('inventory/store', request).subscribe(() => {
            const obj = {
              update: [{objectType: InventoryObject.JOBTEMPLATE, path: result.path}],
              auditLog: {}
            };
            if (result.comments.comment) {
              obj.auditLog = {
                comment: result.comments.comment,
                timeSpent: result.comments.timeSpent,
                ticketLink: result.comments.ticketLink
              }
            }
            this.coreService.post('inventory/release', obj).subscribe();
          });
        }
      }
    });
  }

  delete(): void {
    if (this.editor && this.editor.graph) {
      const cells = this.node ? [this.node.cell] : null;
      this.editor.graph.removeCells(cells, null);
    }
  }

  deleteAll(): void {
    this.node.deleteAll = true;
    this.delete();
  }

  copy(node): void {
    if (this.editor && this.editor.graph) {
      $('#toolbar').find('img:last-child').click();
      let cells;
      if (node) {
        cells = [node.cell];
      } else {
        cells = this.editor.graph.getSelectionCells();
      }
      if (cells && cells.length > 0) {
        if (this.cutCell.length > 0) {
          this.cutCell.forEach(cell => {
            this.workflowService.changeCellStyle(this.editor.graph, cell, false);
          });
        }
        this.cutCell = [];
        this.copyId = [];
        cells.forEach(cell => {
          this.copyId.push(cell.getAttribute('uuid'));
        });

        this.updateToolbar('copy', node ? node.cell : null, 'multiple instructions');
        this.coreService.showCopyMessage(this.message);
      }
    }
    this.saveCopyInstruction()
  }

  cut(node): void {
    if (this.editor && this.editor.graph) {
      $('#toolbar').find('img:last-child').click();
      const graph = this.editor.graph;
      let cells;
      if (node) {
        cells = [node.cell];
      } else {
        cells = graph.getSelectionCells();
      }
      if (cells && cells.length > 0) {

        this.inventoryConf.copiedInstuctionObject = [];
        this.copyId = [];

        if (this.cutCell.length > 0) {
          this.cutCell.forEach(cell => {
            this.workflowService.changeCellStyle(graph, cell, false);
          });
        }
        this.cutCell = [];
        cells.forEach(cell => {
          this.workflowService.changeCellStyle(graph, cell, true);
          this.cutCell.push(cell);
        });


        this.updateToolbar('cut', node ? node.cell : null, 'multiple instructions');
        this.coreService.showCopyMessage(this.message, 'cut');
      }
    }

  }


  private updateToolbar(operation, cell, name = ''): void {
    const self = this;
    $('#toolbar').find('img').each(function (index) {
      if (index === 24) {
        if (!cell && !name) {
          $(this).addClass('disable-link');
          $(this).css('pointer-events', 'auto');
          $(this).attr('title', '');
        } else {
          $(this).removeClass('disable-link');
          $(this).css('pointer-events', '');
          $(this).attr('title', (operation === 'copy' ? 'Paste of ' : '') + (cell ? cell.value.tagName : name));
        }
      }

      var texts = [
        "", "Job", "Try", "Retry", "Finish", "Fail",
        "Fork", "Fork<br>List", "Cycle", "Break", "Lock",
        "Sleep", "Prompt", "Admission<br>Times", "AddOrder", "Post<br>Notices",
        "Expect<br>Notices", "Consume<br>Notices", "If",
        "Case", "CaseWhen", "CaseElse", "Sticky<br>Subagent",
        "Options", "Segment", "Paste"
      ];

      var tooltipKeys = [
        '', 'workflow.toolbar.job', 'workflow.toolbar.try', 'workflow.toolbar.retry',
        'workflow.toolbar.finish', 'workflow.toolbar.fail', 'workflow.toolbar.fork',
        'workflow.toolbar.forkList', 'workflow.toolbar.cycle', 'workflow.toolbar.break',
        'workflow.toolbar.lock', 'workflow.toolbar.sleep', 'workflow.toolbar.prompt',
        'workflow.toolbar.admissionTimes', 'workflow.toolbar.addOrder', 'workflow.toolbar.postNotices',
        'workflow.toolbar.expectNotices', 'workflow.toolbar.consumeNotices', 'workflow.toolbar.if',
        'workflow.toolbar.case', 'workflow.toolbar.caseWhen', 'workflow.toolbar.caseElse',
        'workflow.toolbar.stickySubagent', 'workflow.toolbar.option', 'workflow.toolbar.segment', 'workflow.toolbar.paste'
      ];

      var $img = $(this);
      if (tooltipKeys[index]) {
        self.attachRichTooltip($img[0] as HTMLElement, self.translate.instant(tooltipKeys[index]));
      }

      if ($img.parent('div.img-container').length === 0) {
        $img.wrap('<div class="img-container" style="position: relative; text-align: center;"></div>');
      }

      const hasLicense = sessionStorage.getItem('hasLicense');
      if (index === 22 && hasLicense === 'false') {
        $img.next('span').remove();
        return;
      }

      if ($img.next('span').length === 0) {
        var textContent = texts[index] || "";
        var hasBrTag = textContent.includes('<br>');

        var $text = $('<span></span>')
          .html(textContent)
          .css({
            "display": "block",
            "text-align": "center",
            "font-size": "12px",
            "position": "absolute",
            "width": "100%",
            "left": "50%",
            "transform": "translateX(-50%)",
            "margin-top": hasBrTag ? "-38px" : "-22px",
            "pointer-events": "none",
          });

        $img.after($text);


        if ($img.next('span').html().includes('<br>')) {
          $img.css("padding-bottom", "40px");
        }

        if ([5, 9, 13, 16, 20, 22].includes(index)) {
          var $dashedHr = $('<hr>')
            .css({
              "border": "none",
              "border-bottom": "2px dashed var(--border-color)",
              "margin": "10px 0",
            });

          var $simpleHr = $('<hr>');
          $img.parent('div.img-container').next('hr').after($dashedHr);
          $dashedHr.after($simpleHr);
        }
      }
    });
  }

  private attachRichTooltip(el: HTMLElement, content: string): void {
    if (!content || (el as any).__rtAttached) return;
    (el as any).__rtAttached = true;

    let overlayRef: OverlayRef | null = null;
    let openTimer: any = null;
    let closeTimer: any = null;
    let isDragging = false;
    let contextMenuOpen = false;
    let docOverListener: ((e: MouseEvent) => void) | null = null;
    let keyCaptureHandler: ((e: KeyboardEvent) => void) | null = null;

    const panelMouseUpHandler = () => { isDragging = false; };

    const cancelClose = () => {
      if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
    };

    const removeDocListener = () => {
      if (docOverListener) {
        document.removeEventListener('mouseover', docOverListener);
        docOverListener = null;
      }
    };

    const doClose = () => {
      removeDocListener();
      document.removeEventListener('mouseup', panelMouseUpHandler, true);
      if (keyCaptureHandler) {
        document.removeEventListener('keydown', keyCaptureHandler, true);
        keyCaptureHandler = null;
      }
      isDragging = false;
      contextMenuOpen = false;
      if (!overlayRef) return;
      overlayRef.dispose();
      overlayRef = null;
      this.richTooltipRegistry.unregister(scheduleClose);
    };

    const scheduleClose = () => {
      cancelClose();
      closeTimer = setTimeout(doClose, 150);
    };

    const watchExternalOverlay = () => {
      removeDocListener();
      docOverListener = (e: MouseEvent) => {
        const target = e.target as Element | null;
        if (!target) return;
        
        if (el.contains(target) || target.closest('.cdk-overlay-pane')) {
          cancelClose();
          return;
        }
        
        scheduleClose();
        removeDocListener();
      };
      document.addEventListener('mouseover', docOverListener);
    };

    const open = () => {
      if (overlayRef) return;
      this.richTooltipRegistry.register(scheduleClose);

      const positionStrategy = this.positionBuilder
        .flexibleConnectedTo(el)
        .withFlexibleDimensions(true)
        .withGrowAfterOpen(true)
        .withPush(true)
        .withViewportMargin(8)
        .withPositions([
          {originX: 'center', originY: 'top',    overlayX: 'center', overlayY: 'bottom', offsetY: -8},
          {originX: 'center', originY: 'bottom', overlayX: 'center', overlayY: 'top',    offsetY: 8},
          {originX: 'start',  originY: 'bottom', overlayX: 'start',  overlayY: 'top',    offsetY: 8},
          {originX: 'end',    originY: 'bottom', overlayX: 'end',    overlayY: 'top',    offsetY: 8},
        ]);

      overlayRef = this.overlay.create({
        positionStrategy,
        scrollStrategy: this.overlay.scrollStrategies.reposition(),
        hasBackdrop: false,
        panelClass: 'rich-tooltip-panel',
      });

      const portal = new ComponentPortal(RichTooltipContentComponent);
      const compRef = overlayRef.attach(portal);
      compRef.instance.html = this.sanitizer.bypassSecurityTrustHtml(mdToHtml(content));
      compRef.instance.tooltipId = `rt-toolbar-${++this._tooltipIdSeq}`;

      overlayRef.overlayElement.addEventListener('mouseenter', () => {
        cancelClose();
        removeDocListener();
      });

      overlayRef.overlayElement.addEventListener('mousedown', () => { isDragging = true; });
      document.addEventListener('mouseup', panelMouseUpHandler, true);
      overlayRef.overlayElement.addEventListener('mouseleave', (event: MouseEvent) => {
        if (isDragging || contextMenuOpen) return;
        const related = event.relatedTarget as Element | null;

        if (related && related.closest('.cdk-overlay-pane')) {
          cancelClose();
          watchExternalOverlay();
          return;
        }
        scheduleClose();
      });

      overlayRef.overlayElement.addEventListener('contextmenu', () => {
        contextMenuOpen = true;
        const reset = () => {
          contextMenuOpen = false;
          document.removeEventListener('mousedown', reset, true);
        };
        document.addEventListener('mousedown', reset, true);
      });

      keyCaptureHandler = (e: KeyboardEvent) => {
        if (!(e.ctrlKey || e.metaKey)) return;
        const k = e.key.toLowerCase();
        if (k !== 'c' && k !== 'a' && k !== 'x') return;
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0 || !overlayRef) return;
        try {
          const range = sel.getRangeAt(0);
          if (overlayRef.overlayElement.contains(range.commonAncestorContainer)) {
            e.stopPropagation(); 
          }
        } catch { /* ignore */ }
      };
      document.addEventListener('keydown', keyCaptureHandler, true);

      
      overlayRef.overlayElement.addEventListener('click', (e: MouseEvent) => {
        const anchor = (e.target as HTMLElement).closest('[data-rt-action-type]') as HTMLElement | null;
        if (!anchor) return;
        const type = anchor.getAttribute('data-rt-action-type');
        const param = anchor.getAttribute('data-rt-action-param') || '';
        e.stopPropagation();
        doClose();
        if (type === 'help' || type === 'context') {
          this.coreService.openHelpPage(param);
        } else if (type === 'video') {
          this.coreService.openVideoPage(param);
        }
      });
    };

    const getDelay = (): number => {
      try {
        const prefs = sessionStorage.getItem('preferences');
        const d = parseFloat(prefs ? JSON.parse(prefs).tooltipDelay : '');
        return isNaN(d) ? 200 : d * 1000;
      } catch { return 200; }
    };

    el.addEventListener('mouseenter', () => {
      cancelClose();
      removeDocListener();
      if (openTimer) clearTimeout(openTimer);
      const delay = getDelay();
      if (delay < 0) return;
      openTimer = setTimeout(open, delay > 0 ? delay : 0);
    });

    el.addEventListener('mouseleave', (event: MouseEvent) => {
      if (openTimer) { clearTimeout(openTimer); openTimer = null; }
      const related = event.relatedTarget as Element | null;
      if (related && related.closest('.cdk-overlay-pane')) {
        cancelClose();
        watchExternalOverlay();
        return;
      }
      scheduleClose();
    });

    el.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation(); 
      cancelClose();        
      if (openTimer) { clearTimeout(openTimer); openTimer = null; }
      if (!e.isTrusted) return;
      if (overlayRef) { doClose(); } else { open(); }
    });
  }

  navToWorkflowTab(): void {
    if (this.workflow.hasDeployments || this.data.deployed) {
      const PATH = this.data.path + (this.data.path === '/' ? '' : '/') + this.data.name;
      const pathArr = [];
      const arr = PATH.split('/');
      const workflowFilters = this.coreService.getWorkflowTab();
      workflowFilters.selectedkeys = [];
      workflowFilters.showPanel = PATH;
      const len = arr.length - 1;
      if (len > 1) {
        for (let i = 0; i < len; i++) {
          if (arr[i]) {
            if (i > 0 && pathArr[i - 1]) {
              pathArr.push(pathArr[i - 1] + (pathArr[i - 1] === '/' ? '' : '/') + arr[i]);
            } else {
              pathArr.push('/' + arr[i]);
            }
          } else {
            pathArr.push('/');
          }
        }
      }
      if (pathArr.length === 0) {
        pathArr.push('/');
      }

      workflowFilters.expandedKeys = pathArr;
      workflowFilters.scrollTop = 0;
      workflowFilters.selectedkeys.push(pathArr[pathArr.length - 1]);
      workflowFilters.expandedObjects = [PATH + 'CURRENT'];
      this.router.navigate(['/workflows']).then();
    }
  }

  closeMenu(): void {
    this.node = null;
  }

  /**
   * The toolbar floats over the top-left of the drawing, and the layouts start
   * the drawing about the toolbar's height from the top: the first row (and
   * its action menu) was hidden under it. Keeps the top of the drawing below
   * the toolbar plus room for the first row's block labels, by shifting the
   * view (not the steps). Measured in screen pixels from the toolbar itself,
   * so it holds at any zoom and in every layout and orientation. Runs after
   * every model change (loading, layout, folding), every zoom and every view
   * shift (centring, fit).
   */
  private installToolbarClearance(graph: any): void {
    const LABEL_ROOM = 16;   // block labels / guides reach a little above the first row
    let busy = false;
    const keepClear = () => {
      if (busy || !graph.container) {
        return;
      }
      const toolbar = document.getElementById('toolbar-icons');
      const rect = toolbar && toolbar.offsetParent ? toolbar.getBoundingClientRect() : null;
      const clearance = rect && rect.height > 0
        ? Math.max(0, rect.bottom - graph.container.getBoundingClientRect().top) + LABEL_ROOM
        : 0;
      const bounds = graph.getGraphBounds();
      if (!bounds || (bounds.width === 0 && bounds.height === 0)) {
        return;
      }
      const view = graph.view;
      const t = view.translate;
      // Never above the layout's own position (translate 0): without the
      // toolbar the drawing goes back to where the layout put it.
      const ty = Math.max(0, t.y + (clearance - bounds.y) / view.scale);
      if (Math.abs(ty - t.y) > 0.5) {
        busy = true;
        try {
          view.setTranslate(t.x, ty);
        } finally {
          busy = false;
        }
      }
    };
    graph.getModel().addListener(mxEvent.CHANGE, keepClear);
    graph.view.addListener(mxEvent.SCALE, keepClear);
    graph.view.addListener(mxEvent.SCALE_AND_TRANSLATE, keepClear);
    // Centring (WorkflowService.center -> graph.center) moves the view too: for
    // a drawing taller than the window (typical top-down) mxGraph puts its top
    // exactly at the upper edge, under the toolbar. Our own shift is ignored
    // (busy).
    graph.view.addListener(mxEvent.TRANSLATE, keepClear);
  }

  /**
   * Block instructions inside `cell` that can be expanded / collapsed: only the
   * nearest ones (allLevels false: "Next level") or all of them at any depth
   * ("All levels"). Nested instructions are model children of their block.
   */
  childBlocks(graph: any, cell: any, allLevels: boolean): any[] {
    const model = graph.getModel();
    const blocks = [];
    const visit = (parent: any) => {
      const count = model.getChildCount(parent);
      for (let i = 0; i < count; i++) {
        const child = model.getChildAt(parent, i);
        if (!model.isVertex(child)) {
          continue;
        }
        if (model.getChildCount(child) > 0 && graph.isCellFoldable(child, !graph.isCellCollapsed(child))) {
          blocks.push(child);
          if (allLevels) {
            visit(child);
          }
        } else {
          visit(child);
        }
      }
    };
    if (cell) {
      visit(cell);
    }
    return blocks;
  }

  /**
   * Action menu of a block instruction: expand / collapse its child instructions,
   * the next level or all levels. The block itself stays as it is, except that
   * expanding opens it first when it is collapsed (else nothing would be seen).
   * One fold and one layout; the block stays in place on screen.
   */
  foldChildBlocks(node: any, collapse: boolean, allLevels: boolean): void {
    const graph = this.editor?.graph;
    const cell = node?.cell;
    if (!graph || !cell || !graph.isEnabled()) {
      return;
    }
    const cells = this.childBlocks(graph, cell, allLevels).filter((c: any) => graph.isCellCollapsed(c) !== collapse);
    if (!collapse && graph.isCellCollapsed(cell)) {
      cells.unshift(cell);
    }
    if (cells.length > 0) {
      graph.foldAnchor = cell;
      graph.foldCells(collapse, false, cells, null, null);
    }
  }

  validate(): void {
    if (this.invalidMsg && this.invalidMsg.match(/orderPreparation/)) {
      this.selectedNode = null;
    } else {
      if (!this.workflow.valid) {
        const data = this.coreService.clone(this.workflow.configuration);
        const flag = this.modifyJSON(data, true, true);
        if (flag) {
          this.invalidMsg = '';
          this.validateByURL(data);
        }
      }
    }
  }

  exportJSON(): void {
    this.closeMenu();
    if (this.workflow.configuration && this.workflow.configuration.instructions && this.workflow.configuration.instructions.length > 0) {
      this.editor.graph.clearSelection();
      const name = (this.workflow.name || 'workflow') + '.workflow.json';
      const fileType = 'application/octet-stream';
      let data = this.coreService.clone(this.workflow.configuration);
      const flag = this.modifyJSON(data, true, true);
      if (!flag) {
        this.workflow.valid = false;
        return;
      }
      if (typeof data === 'object') {
        const newData: any = {};
        if (this.orderPreparation) {
          newData.orderPreparation = this.orderPreparation;
        }
        newData.instructions = data.instructions;
        if (this.title) {
          newData.title = this.title;
        }
        if (this.timeZone) {
          newData.timeZone = this.timeZone;
        }
        if (this.dayOffset) {
          newData.dayOffset = this.dayOffset;
        }
        if (this.documentationName) {
          newData.documentationName = this.documentationName;
        }
        if (this.jobResourceNames.length > 0) {
          newData.jobResourceNames = this.jobResourceNames;
        }
        newData.jobs = data.jobs;
        data = JSON.stringify(newData, undefined, 2);
      }
      const blob = new Blob([data], {type: fileType});
      saveAs(blob, name);
    }
  }

  importJSON(): void {
    const modal = this.modal.create({
      nzTitle: undefined,
      nzContent: FileUploaderComponent,
      nzData: {
        type: 'WORKFLOW'
      },
      nzClassName: 'lg',
      nzFooter: null,
      nzAutofocus: null,
      nzClosable: false,
      nzMaskClosable: false
    });
    modal.afterClose.subscribe(result => {
      if (result) {
        WorkflowComponent.parseWorkflowJSON(result);
        const res = {
          configuration: result
        };
        this.initObjects(res);
        this.workflow.configuration = this.coreService.clone(result);
        this.workflow.actual = JSON.stringify(res.configuration);

        if (this.workflow.configuration.jobs) {
          if (this.workflow.configuration.jobs && !isEmpty(this.workflow.configuration.jobs)) {
            this.jobs = Object.entries(this.workflow.configuration.jobs).map(([k, v]) => {
              return {name: k, value: v};
            });
          }
        }
        if (!res.configuration.instructions || res.configuration.instructions.length === 0) {
          this.invalidMsg = 'workflow.message.emptyWorkflow';
        } else {
          this.validateByURL(res.configuration);
        }

        this.updateXMLJSON(false);
        this.history = {past: [], present: '', future: [], type: 'new'};
        this.storeData(result);
        this.ref.markForCheck();
      }
    });
  }

  onSelect(name) {
    if (this.selectedNode) {
      this.selectedNode.isTreeShow = false;
      this.selectedNode.obj.workflowName = name;
      this.getWorkflow(true);
    }
  }

  onSelectBlur(): void {
    if (this.selectedNode) {
      this.selectedNode.isTreeShow = false;
    }
  }

  onBlur(value: string): void {
    this.checkExpectNoticeExp(value);
  }

  checkExpectNoticeExp(event): void {
    if (this.selectedNode) {
      this.selectedNode.isTreeShow = false;
      this.ref.markForCheck();
      $('.ant-select-tree-dropdown').hide();
    }
    if (event) {
      this.selectedNode.obj.noticeBoardName = '';
      const doc = this.cm.codeEditor.getDoc();
      const cursor = doc.getCursor();  
      if (this.cm.codeEditor.getSelection()) {
        let text = this.cm.codeEditor.getValue();
        text = text.replace(this.cm.codeEditor.getSelection(), event);
        this.cm.codeEditor.setValue(text);
        cursor.ch = text.length;
      } else {
        doc.replaceRange("'" + event + "'", cursor);
        cursor.ch = cursor.ch + (event.length + 2);
      }
      this.cm.codeEditor.focus();
      doc.setCursor(cursor);
    }
  }

  @HostListener('window:beforeunload', ['$event'])
  beforeunload(event: any): void {
    if (this._pendingStoreFailure) {
      event.preventDefault();
      event.returnValue = true;
    }
    if (this.data.type) {
      this.ngOnDestroy();
    }
  }

  @HostListener('window:resize')
  onResize(): void {
    this.centered(true);
    this.checkGraphHeight();
  }

  /**
   * Sizes the graph area and the minimap. keepScroll: keep the graph scrolled
   * where it is (hiding / showing the minimap); otherwise (start-up, window
   * resize) the graph is scrolled back to the top as before.
   */
  private checkGraphHeight(keepScroll = false): void {
    if (this.editor) {
      const graphEl = document.getElementById('graph');
      const scrollBefore = keepScroll && graphEl ? {left: graphEl.scrollLeft, top: graphEl.scrollTop} : null;
      setTimeout(() => {
        const dom = $('.graph-container');

        if (dom && dom.position()) {
          let _top = dom.position().top;
          if (_top > 40) {
            _top = 35;
          }
          const top = (_top + $('#rightPanel').position().top);
          const ht = 'calc(100vh - ' + (top + 22) + 'px)';
          dom.css({height: ht, 'scroll-top': '0'});
          const outln = $('#outlineContainer');
          const graphEle = $('#graph');
          if (!this.showMinimap) {
            // Minimap hidden: the graph uses the full area (the same default
            // sizes each mode already relies on for its other dimension).
            outln.hide();
            graphEle.css({width: '', height: ''});
            $('.prev-next-icon').css({bottom: ''});
          } else if (this.isHorizontalFlow()) {
            outln.show();
            outln.css({
              height: '112px',
              top: 'calc(100vh - ' + (top + 89) + 'px)',
              width: dom.width() + 'px',
              'scroll-left': '0'
            });
            // width: '' undoes the column layout's width after switching orientation
            graphEle.css({height: 'calc(100vh - ' + (top + 124) + 'px)', width: ''});
            $('.prev-next-icon').css({bottom: '116px'});
          } else {
            outln.show();
            // height / top / width: '' undo the strip layout after switching orientation
            graphEle.css({width: 'calc(100% - 154px)', height: ''});
            outln.css({height: ht, top: '', width: '', 'scroll-top': '0'});
            $('.prev-next-icon').css({bottom: ''});
          }
          if (this.showMinimap && this.minimapOutline) {
            // Redraw the minimap at its (possibly new) size after being hidden.
            this.minimapOutline.update(true);
          }
          if (scrollBefore && graphEl) {
            // Resizing can move the scroll position: put it back.
            graphEl.scrollLeft = scrollBefore.left;
            graphEl.scrollTop = scrollBefore.top;
          } else {
            graphEle.animate({
              scrollTop: 0
            }, 300);
          }
        }
      }, 10);
    }
  }

  /** Flow direction: preferences.workflowLayout ('vertical'/'horizontal'), else orientation. */
  private isHorizontalFlow(): boolean {
    return flowDirection(this.preferences?.workflowLayout, this.preferences?.orientation) === 'horizontal';
  }

  private validateJSON(): void {
    if (!this.isUpdate) {
      this.isUpdate = true;
      if (this.workflow.configuration && this.workflow.configuration.instructions && this.workflow.configuration.instructions.length > 0) {
        const data = this.coreService.clone(this.workflow.configuration);
        const valid = this.modifyJSON(data, true, false);
        this.saveJSON(valid ? data : 'false');
      }
      setTimeout(() => {
        this.isUpdate = false;
      }, 50);
    }
  }

  deploy(): void {
    if (this.selectedNode) {
      this.initEditorConf(this.editor, false, true);
      setTimeout(() => {
        if (this.isStore) {
          this._reload();
        } else {
          this.dataService.reloadTree.next({deploy: this.workflow});
        }
      }, 500);
    } else {
      const orderPrepChanged = !isEqual(
        JSON.stringify(this.lastSavedOrderPreparation),
        JSON.stringify(this.orderPreparation || {})
      );
      if (orderPrepChanged && !this.isStore) {
        this.saveJSON(false);
      }
      if (this.isStore) {
        this._reload();
      } else {
        this.dataService.reloadTree.next({deploy: this.workflow});
      }
      this.impactShown = false;
    }
  }

  private _reload(): void {
    setTimeout(() => {
      if (this.isStore) {
        this._reload();
      } else {
        this.dataService.reloadTree.next({deploy: this.workflow});
      }
    }, 100);
  }

  backToListView(): void {
    this.dataService.reloadTree.next({back: this.workflow});
  }

  navToObj(name, type): void {
    this.dataService.reloadTree.next({navigate: {name, type}});
  }

  changeDataType(type, variable): void {
    if (!this.isDisplayType(type)) {
      delete variable.value.display;
    }
    if (type === 'List' || type === 'Map') {
      delete variable.value.default;
      delete variable.value.default1;
      delete variable.value.final;
      delete variable.value.list;
      delete variable.value.map;
      // variable.value.listParameters = [];
      this.addVariableToList(variable.value);
    } else {
      switch (type) {
        case 'String':
          variable.value.default = String(variable.value.default);
          if (variable.value.default == 'undefined' || variable.value.default == 'null') {
            variable.value.default = ''
          }
          break;
        case 'Number':
          variable.value.default = this.convertToNumberIfValid(variable.value.default);
          break;

        case 'Boolean':
          const booleanMapping: { [key: string]: boolean } = {
            '1': true,
            '0': false,
            'true': true,
            'false': false,
            'yes': true,
            'no': false,
            'on': true,
            'off': false,
          };

          const defaultValue = String(variable.value.default).toLowerCase();
          if (defaultValue in booleanMapping) {
            variable.value.default = booleanMapping[defaultValue];
          } else {
            variable.value.default = false;
          }
          break;

        default:
          variable.value.default = '';
          variable.value.final = '';
          break;
      }
      if (variable.value.default === 'undefined') {
        variable.value.default = ''
      }
      delete variable.value.listParameters;
    }
    this.updateOtherProperties('variable');
  }

  changeSubDataType(type, variable): void {
    switch (type) {
      case 'String':
        variable.value.default = String(variable.value.default);
        if (variable.value.default == 'undefined' || variable.value.default == 'null') {
          variable.value.default = ''
        }
        break;
      case 'Number':
        variable.value.default = this.convertToNumberIfValid(variable.value.default);
        if (variable.value.default === '') {
          variable.value.default = undefined
        }
        break;

      case 'Boolean':
        const booleanMapping: { [key: string]: boolean } = {
          '1': true,
          '0': false,
          'true': true,
          'false': false,
          'yes': true,
          'no': false,
          'on': true,
          'off': false,
        };

        const defaultValue = String(variable.value.default).toLowerCase();
        if (defaultValue in booleanMapping) {
          variable.value.default = booleanMapping[defaultValue];
        } else {
          variable.value.default = false;
        }
        break;

      default:
        variable.value.default = '';
        variable.value.final = '';
        break;
    }

    delete variable.value.listParameters;
    this.updateOtherProperties('variable');
  }

  convertToNumberIfValid(value: string): string | number {
    const stringValue = value != null ? String(value) : '';

    const trimmedValue = stringValue.trim();

    if (trimmedValue.toLowerCase() === 'true') {
      return 1; // Convert "true" to 1
    }
    if (trimmedValue.toLowerCase() === 'false') {
      return 0; // Convert "false" to 0
    }

    if (!isNaN(Number(trimmedValue)) && trimmedValue !== '') {
      return Number(trimmedValue); // Convert and return the number
    }

    return '';
  }

  private init(): void {
    this.fullScreen = false;
    this.inventoryConf = this.coreService.getConfigurationTab();
    if (!this.dummyXml) {
      this.propertyPanelWidth = localStorage['propertyPanelWidth'] ? parseInt(localStorage['propertyPanelWidth'], 10) : 460;
      this.loadConfig();
      this.dummyXml = true;
      this.createEditor(() => {
        this.getWorkflowObject();
        this.handleWindowEvents();
      });
    } else {
      this.getWorkflowObject();
    }
    if (!this.isTrash) {
      this.initTreeObject();
      if (this.documentationTree.length === 0 && this.permission.joc.documentations.view) {
        this.coreService.post('tree', {
          onlyWithAssignReference: true,
          types: ['DOCUMENTATION']
        }).subscribe((res) => {
          this.documentationTree = this.coreService.prepareTree(res, false);
        });
      }
    }
    this.fetchTags()
  }

  private getWorkflowObject(): void {
    if (!this.inventoryConf.copiedInstuctionObject || this.inventoryConf.copiedInstuctionObject.length === 0) {
      this.updateToolbar('copy', null);
    } else if (this.inventoryConf.copiedInstuctionObject.length > 0) {
      if (this.inventoryConf.copiedInstuctionObject.length > 1) {
        this.updateToolbar('copy', null, 'multiple instructions');
      } else {
        this.updateToolbar('copy', null, this.inventoryConf.copiedInstuctionObject[0].TYPE);
      }
    }
    this.error = false;
    this.history = {past: [], present: '', future: [], type: 'new'};
    this._storeQueued = false;
    this.isLoading = true;
    this.invalidMsg = '';
    this._pendingStoreFailure = false;
    const obj: any = {
      objectType: this.objectType,
      path: this.data.path + (this.data.path === '/' ? '' : '/') + this.data.name
    };
    if (this.inventoryService.checkDeploymentStatus.isChecked && !this.isTrash) {
      obj.controllerId = this.schedulerId;
    }
    let isSame = false;
    if (this.workflow.name === this.data.name) {
      isSame = true;
    }

    const URL = this.isTrash ? 'inventory/trash/read/configuration' : 'inventory/read/configuration';
    this.coreService.post(URL, obj).subscribe({
      next: (res: any) => {
        if (!this.isTrash) {
          this.fetchWorkflowTags(res.path, () => {
            this.autoExpandVariable(res.path);
          });
        }
        this.isLocalChange = '';
        this.lastModified = res.configurationDate;
        this.isReferencedBy = res.isReferencedBy;
        this.isLoading = false;
        if ((this.data.path + (this.data.path === '/' ? '' : '/') + this.data.name) === res.path) {
          if (this.data.deployed !== res.deployed) {
            this.data.deployed = res.deployed;
          }
          if (this.data.id !== res.id) {
            this.data.id = res.id;
          }
          if (this.data.valid !== res.valid) {
            this.data.valid = res.valid;
          }
          this.data.syncState = res.syncState;
          this.jobs = [];
          this.variableDeclarations = {parameters: [], allowUndeclared: false};
          this.orderPreparation = {};
          this.jobResourceNames = [];
          if (res.configuration) {
            delete res.configuration.TYPE;
            delete res.configuration.path;
            delete res.configuration.version;
            delete res.configuration.versionId;
          } else {
            res.configuration = {};
          }
          try {
            if (!res.configuration.instructions || res.configuration.instructions.length === 0) {
              this.invalidMsg = 'workflow.message.emptyWorkflow';
            } else if (!res.valid) {
              this.validateByURL(res.configuration);
            }
            this.initObjects(res);
            this.workflow = res;
            this.workflow.path1 = this.data.path;
            this.workflow.name = this.data.name;
            this.workflow.actual = JSON.stringify(res.configuration);
            if (this.workflow.configuration.jobs) {
              if (this.workflow.configuration.jobs && !isEmpty(this.workflow.configuration.jobs)) {
                this.jobs = Object.entries(this.workflow.configuration.jobs).map(([k, v]) => {
                  return {name: k, value: v};
                });
              }
            }

            this.updateXMLJSON(false);
            if (!isSame) {
              this.centered();
            }
            this.checkGraphHeight();
            this.history.present = JSON.stringify(this.extendJsonObj(JSON.parse(this.workflow.actual)));
            if (this.editor) {
              this.updateJobs(this.editor.graph, true);
              this.ref.markForCheck();
            }
            if (this.workflowService.getJobValue()) {
              this.navToJob(this.workflow.configuration, this.workflowService.getJobValue());
              this.workflowService.setJobValue('')
            }
            if (this.isCopiedWorkflow) {
              const keysArray = Object.keys(res.configuration.jobs);
              this.fetchJobTags(keysArray, this.copiedWorkflowJobTags.copiedWorkflowPath, (copiedTagsData) => {
                if (copiedTagsData && copiedTagsData.length > 0) {
                  this.storeJobTags(this.copiedWorkflowJobTags.newWorkflowPath, copiedTagsData, true);
                }
              });

              this.fetchCopiedWorkflowTags(keysArray, this.copiedWorkflowJobTags.copiedWorkflowPath, (copiedTagsData) => {
                if (copiedTagsData && copiedTagsData.length > 0) {
                  this.storeCopiedWorkflowTags(this.copiedWorkflowJobTags.newWorkflowPath, copiedTagsData, true);
                }
              });
              delete this.data?.copied
              this.isCopiedWorkflow = false
            }

          } catch (e) {
            console.error(e);
          }
        }
      }, error: () => { this.isLoading = false; this.ref.markForCheck(); }
    });
  }

  getReferences(type): void {
    const obj: any = {
      objectType: this.objectType,
      path: this.data.path + (this.data.path === '/' ? '' : '/') + this.data.name
    };
    this.modal.create({
      nzTitle: undefined,
      nzClassName: 'lg',
      nzContent: ShowReferenceComponent,
      nzData: {
        obj,
        preferences: this.preferences,
        type
      },
      nzFooter: null,
      nzAutofocus: null,
      nzClosable: false,
      nzMaskClosable: false
    }).afterClose.subscribe(result => {
      if (result) {
        const name = result.path ? result.path.substring(result.path.lastIndexOf('/') + 1, result.path.length) : result.name;
        this.navToObj(name, result.type)
      }
    });
  }


  onInput(inputValue: any): void {
    if (this.data.deployed && !this.impactShown && this.isReferencedBy.schedules && inputValue !== null && inputValue !== undefined && inputValue !== '') {
      this.changeImpact();
    }
  }

  handleClick(): void {
    if (this.data.deployed && !this.impactShown && this.isReferencedBy.schedules) {
      this.changeImpact();
    }
  }


  changeImpact(): void {
    this.impactShown = true;
    const obj: any = {
      objectType: this.objectType,
      path: this.data.path + (this.data.path === '/' ? '' : '/') + this.data.name
    };
    this.modal.create({
      nzTitle: undefined,
      nzClassName: 'lg',
      nzContent: ChangeImpactDialogComponent,
      nzData: {
        obj: obj
      },
      nzFooter: null,
      nzAutofocus: null,
      nzClosable: false,
      nzMaskClosable: false
    }).afterClose.subscribe(result => {
      if (result) {
        const name = result.name.substring(result.name.lastIndexOf('/') + 1);
        this.navToObj(name, result.type)
      }
    });
  }

  private initObjects(res): void {
    if (res.configuration.orderPreparation) {
      this.orderPreparation = this.coreService.clone(res.configuration.orderPreparation);
    }
    if (res.configuration.jobResourceNames) {
      this.jobResourceNames = this.coreService.clone(res.configuration.jobResourceNames);
    }
    this.documentationName = res.configuration.documentationName;
    this.title = res.configuration.title;
    this.timeZone = res.configuration.timeZone;
    if (!this.timeZone) {
      this.timeZone = this.preferences.zone;
    }
    this.dayOffset = res.configuration.dayOffset || '';
    delete res.configuration.orderPreparation;
    delete res.configuration.jobResourceNames;
    delete res.configuration.documentationName;
    delete res.configuration.title;
    delete res.configuration.timeZone;
    delete res.configuration.dayOffset;

    this.extraConfiguration = {
      title: this.title,
      timeZone: this.timeZone,
      dayOffset: this.dayOffset,
      documentationName: this.documentationName,
      jobResourceNames: this.coreService.clone(this.jobResourceNames),
    };

    if (!this.orderPreparation && this.variableDeclarations.parameters && this.variableDeclarations.parameters.length === 0) {
      this.addVariable();
    }
    this.updateOrderPreparation();
    this.fetchClipboard();
    this.lastSavedOrderPreparation = this.coreService.clone(this.orderPreparation || {});
  }

  private updateOrderPreparation(): void {
    if (this.orderPreparation && !isEmpty(this.orderPreparation)) {
      this.variableDeclarations.allowUndeclared = this.orderPreparation.allowUndeclared;
      if (this.orderPreparation.parameters && !isEmpty(this.orderPreparation.parameters)) {
        const temp = this.coreService.clone(this.orderPreparation.parameters);
        this.storedVariableValues = {};
        this.variableDeclarations.parameters = Object.entries(temp).map(([k, v]) => {
          const val: any = v;
          const stored: any = this.storedVariableValues[k] = {};
          if (val.type === 'List' || val.type === 'Map') {
            delete val.default;
            delete val.final;
            delete val.list;
            delete val.map;
            if (val.listParameters) {
              val.listParameters = Object.entries(val.listParameters).map(([k1, v1]) => {
                return {name: k1, value: v1};
              });
            } else {
              this.addVariableToList(val);
            }
          } else if (val.final) {
            delete val.listParameters;
            val.type = 'Final';
            stored.final = val.final;
            val.final = this.coreService.toShownValue(val.final, 'V');
          } else if (val.default) {
            delete val.listParameters;
            if (val.type === 'String') {
              stored.default = val.default;
              val.default = this.coreService.toShownValue(val.default, 'V');
            } else if (val.type === 'Boolean') {
              val.default = (val.default === true || val.default === 'true');
            }
          }
          if (val.list) {
            stored.list = [...val.list];
            val.list = val.list.map((item) => ({name: this.coreService.toShownValue(item, 'V')}));
          }
          return {name: k, value: val};
        });
      } else {
        this.variableDeclarations.parameters = [];
      }
    }
  }

  addVariableToList(variable): void {
    const param = {
      name: '',
      value: {
        type: 'String'
      }
    };
    if (!variable.listParameters) {
      variable.listParameters = [];
    }
    if (!this.coreService.isLastEntryEmpty(variable.listParameters, 'name', '')) {
      variable.listParameters.push(param);
    }
  }

  addArgumentToList(data): void {
    const arr = [];
    data.list.forEach(item => {
      arr.push({
        name: item.name,
        type: item.value.type,
        value: (item.value.value || item.value.default),
        isRequired: (item.isRequired || item.value.isRequired)
      });
    });
    let flag = false;
    for (const i in data.actualList) {
      for (const j in data.actualList[i]) {
        if (!data.actualList[i][j].value && data.actualList[i][j].value !== 0 && data.actualList[i][j].value !== false) {
          flag = true;
          break;
        }
      }
      if (flag) {
        break;
      }
    }
    if (!flag) {
      data.actualList.push(arr);
    }
  }

  updateArgumentList(): void {
    this.selectedNode.obj.argumentList = [];
    this.selectedNode.obj.forkListArguments = [];
    this.selectedNode.obj.mapArguments = [];
    if (this.selectedNode.obj.workflow.orderPreparation && this.selectedNode.obj.workflow.orderPreparation.parameters && !isEmpty(this.selectedNode.obj.workflow.orderPreparation.parameters)) {
      this.selectedNode.obj.argumentList = Object.entries(this.selectedNode.obj.workflow.orderPreparation.parameters).map(([k, v]) => {
        const val: any = v;

        if (val.type === 'List') {
          const actualList = [];
          if (val.listParameters) {
            if (isArray(val.listParameters)) {
              val.listParameters.forEach((item) => {
                const obj: any = {
                  name: item.name,
                  type: item.value.type,
                  value: item.value.default,
                  isRequired: true
                };
                if (item.default || item.default == 0 || item.default == false) {
                  obj.isRequired = false;
                }
                item.isRequired = obj.isRequired;
                actualList.push(obj);
              });
            } else {
              val.listParameters = Object.entries(val.listParameters).map(([k1, v1]) => {
                const val1: any = v1;
                const obj = {
                  name: k1,
                  type: val1.type,
                  value: val1.default,
                  isRequired: true
                };
                if (val1.default || val1.default == 0 || val1.default == false) {
                  obj.isRequired = false;
                }
                val1.isRequired = obj.isRequired;
                actualList.push(obj);
                return {name: k1, value: val1};
              });
            }
            this.selectedNode.obj.forkListArguments.push({name: k, list: val.listParameters, actualList: [actualList]});
          }
        } else if (val.type === 'Map') {
          const actualMap = [];
          if (val.listParameters) {
            if (isArray(val.listParameters)) {
              val.listParameters.forEach((item) => {
                const obj: any = {
                  name: item.name,
                  type: item.value.type,
                  value: item.value.default,
                  isRequired: true
                };
                if (item.default || item.default == 0 || item.default == false) {
                  obj.isRequired = false;
                }
                item.isRequired = obj.isRequired;
                actualMap.push(obj);
              });
            } else {
              val.listParameters = Object.entries(val.listParameters).map(([k1, v1]) => {
                const val1: any = v1;
                const obj = {
                  name: k1,
                  type: val1.type,
                  value: val1.default,
                  isRequired: true
                };
                if (val1.default || val1.default == 0 || val1.default == false) {
                  obj.isRequired = false;
                }
                val1.isRequired = obj.isRequired;
                actualMap.push(obj);
                return {name: k1, value: val1};
              });
            }
            this.selectedNode.obj.mapArguments.push({name: k, map: val.listParameters, actualMap: [actualMap]});
          }
        } else {
          let isExist = false;
          for (let i = 0; i < this.selectedNode.obj.arguments.length; i++) {
            if (this.selectedNode.obj.arguments[i].name === k) {
              this.selectedNode.obj.arguments[i].type = val.type;
              this.selectedNode.obj.arguments[i].isExist = true;
              if (!val.default && val.default !== false && val.default !== 0 && !isExist) {
                this.selectedNode.obj.arguments[i].isRequired = true;
              }
              isExist = true;
              break;
            }
          }
          if (!val.default && val.default !== false && val.default !== 0 && !isExist) {
            if (!val.final) {
              this.selectedNode.obj.arguments.push({name: k, type: val.type, isRequired: true, isExist: true});
            }
          }
        }
        return {name: k, value: v};
      });
      this.selectedNode.obj.argumentList = this.selectedNode.obj.argumentList.filter((item) => {
        if (item.value.type === 'List') {
          return false;
        }
        return !item.value.final;
      });
      if (this.selectedNode.obj.arguments && this.selectedNode.obj.arguments.length > 0) {
        this.selectedNode.obj.arguments = this.selectedNode.obj.arguments.filter(item => {
          if (isArray(item.value)) {
            this.coreService.setForkListVariables(item, this.selectedNode.obj.forkListArguments);
          } else if (typeof item.value === 'object') {
            const notExistArr = [];
            for (let x in this.selectedNode.obj.mapArguments) {
              if (this.selectedNode.obj.mapArguments[x].name === item.name) {

                item.value = Object.entries(item.value).map(([k1, v1]) => {
                  let type, isRequired = true;
                  for (const prop in this.selectedNode.obj.mapArguments[x].map) {
                    if (this.selectedNode.obj.mapArguments[x].map[prop].name === k1) {
                      type = this.selectedNode.obj.mapArguments[x].map[prop].value.type;
                      isRequired = this.selectedNode.obj.mapArguments[x].map[prop].value.isRequired;
                      break;
                    }
                  }
                  const obj = {name: k1, value: v1, type, isRequired};
                  obj.value = this.coreService.toShownValue(obj.value, 'E');
                  this.coreService.checkDataType(obj);
                  return obj;
                });
                for (const prop in this.selectedNode.obj.mapArguments[x].map) {

                  let flag = false;
                  for (const j in item.value) {
                    if (this.selectedNode.obj.mapArguments[x].map[prop].name === item.value[j].name) {
                      flag = true;
                      break;
                    }
                  }
                  if (!flag) {
                    let isDuplicate = false;
                    for (let y in notExistArr) {
                      if (notExistArr[y].name == this.selectedNode.obj.mapArguments[x].map[prop].name) {
                        isDuplicate = true;
                        break;
                      }
                    }
                    if (!isDuplicate) {
                      notExistArr.push(this.selectedNode.obj.mapArguments[x].map[prop]);
                    }
                  }
                }
                if (notExistArr.length > 0) {
                  notExistArr.forEach(val => {
                    const obj = {
                      name: val.name,
                      type: val.value.type,
                      value: (val.value.value || val.value.default),
                      isRequired: val.value.isRequired || val.isRequired
                    };
                    this.coreService.checkDataType(obj);
                    item.value.push(obj);
                  })
                }
                this.selectedNode.obj.mapArguments[x].actualMap = [item.value];
                break;
              }
            }
          } else {
            if (item.isExist) {
              delete item.isExist;
              return true;
            }
            if ((this.selectedNode.obj.workflow.orderPreparation?.allowUndeclared && this.allowUndeclaredVariables)) {
              item.isTextField = true;
              return true;
            }
          }
          return false;
        });
      }
    } else if ((this.selectedNode.obj.workflow.orderPreparation?.allowUndeclared && this.allowUndeclaredVariables)) {
      if (this.selectedNode.obj.arguments && this.selectedNode.obj.arguments.length > 0) {
        this.selectedNode.obj.arguments.forEach(item => {
          if (!isArray(item.value)) {
            item.isTextField = true;
          }
        });
      }
    } else {
      this.selectedNode.obj.arguments = [];
    }
    this.updateSelectItems();
  }

  checkVariableType(argument): void {
    let obj = this.selectedNode.obj.workflow.orderPreparation.parameters[argument.name];
    if (obj) {
      argument.type = obj.type;
      if (!obj.default && obj.default !== false && obj.default !== 0) {
        argument.isRequired = true;
      }
    }
    this.updateSelectItems();
    this.matchWithExistingArguments();
  }

  updateSelectItems(): void {
    for (let i = 0; i < this.selectedNode.obj.argumentList.length; i++) {
      this.selectedNode.obj.argumentList[i].isSelected = false;
      for (let j = 0; j < this.selectedNode.obj.arguments.length; j++) {
        if (this.selectedNode.obj.argumentList[i].name === this.selectedNode.obj.arguments[j].name) {
          this.selectedNode.obj.argumentList[i].isSelected = true;
          break;
        }
      }
    }

    this.ref.markForCheck();
  }

  removeArgument(data): void {
    for (let i = 0; i < this.selectedNode.obj.argumentList.length; i++) {
      if (this.selectedNode.obj.argumentList[i].name === data.name) {
        this.selectedNode.obj.argumentList[i].isSelected = false;
        break;
      }
    }
    for (let j = 0; j < this.selectedNode.obj.arguments.length; j++) {
      if (this.selectedNode.obj.arguments[j].name === data.name) {
        this.selectedNode.obj.arguments.splice(j, 1);
        break;
      }
    }
  }

  addUndeclaredArgument(): void {
    const param: any = {
      name: '',
      value: '',
      isTextField: true
    };
    if (this.selectedNode.obj.arguments) {
      if (!this.coreService.isLastEntryEmpty(this.selectedNode.obj.arguments, 'name', '')) {
        this.selectedNode.obj.arguments.push(param);
      }
    }
  }

  addAllArguments(): void {
    for (let i = 0; i < this.selectedNode.obj.argumentList.length; i++) {
      if (this.selectedNode.obj.argumentList[i].value && this.selectedNode.obj.argumentList[i].value.type !== 'List') {
        let flag = false;
        for (const j in this.selectedNode.obj.arguments) {
          if (this.selectedNode.obj.arguments[j].name === this.selectedNode.obj.argumentList[i].name) {
            flag = true;
            break;
          }
        }
        if (!flag) {
          this.selectedNode.obj.argumentList[i].isSelected = true;
          const obj = {
            name: this.selectedNode.obj.argumentList[i].name,
            type: this.selectedNode.obj.argumentList[i].value.type,
            value: '',
            isRequired: false
          };
          if (this.selectedNode.obj.argumentList[i].value.default) {
            this.selectedNode.obj.argumentList[i].value.default = this.coreService.toShownValue(this.selectedNode.obj.argumentList[i].value.default, 'E');
            if (this.selectedNode.obj.argumentList[i].value.type === 'Boolean') {
              this.selectedNode.obj.argumentList[i].value.default = (this.selectedNode.obj.argumentList[i].value.default === true || this.selectedNode.obj.argumentList[i].value.default === 'true');
            }
            obj.value = this.selectedNode.obj.argumentList[i].value.default;
          }
          if (!this.selectedNode.obj.argumentList[i].value.default && this.selectedNode.obj.argumentList[i].value.default !== false && this.selectedNode.obj.argumentList[i].value.default !== 0) {
            obj.isRequired = true;
          }
          this.selectedNode.obj.arguments.push(obj);
        }
      }
    }
    this.matchWithExistingArguments();
  }

  private matchWithExistingArguments(): void {
    if (this.orderPreparation && this.orderPreparation.parameters && !isEmpty(this.orderPreparation.parameters)) {
      const arr = Object.entries(this.orderPreparation.parameters).map(([k, v]) => {
        const val: any = v;
        return {name: k, value: val};
      });

      for (let i = 0; i < arr.length; i++) {
        if (arr[i].value && arr[i].value.type !== 'List') {
          for (const j in this.selectedNode.obj.arguments) {
            if (this.selectedNode.obj.arguments[j].name === arr[i].name) {
              if (!this.selectedNode.obj.arguments[j].value) {
                this.selectedNode.obj.arguments[j].value = '$' + this.selectedNode.obj.arguments[j].name;
              }
              break;
            }
          }
        }
      }
    }
  }

  addVariable(): void {
    const param = {
      name: '',
      value: {
        type: 'String'
      }
    };
    if (this.variableDeclarations.parameters) {
      if (!this.coreService.isLastEntryEmpty(this.variableDeclarations.parameters, 'name', '')) {
        this.variableDeclarations.parameters.push(param);
      }
    }
  }

  checkDuplicateEntries(variable, index, list): void {
    if (variable.name) {
      for (let i = 0; i < list.length; i++) {
        if (list[i].name === variable.name && i !== index) {
          variable.name = '';
          this.toasterService.warning(list[i].name + ' is already exist');
          break;
        }
      }
    }
    if (variable.name) {
      this.updateOtherProperties('variable');
    }
  }

  nestedDrop(event: CdkDragDrop<string[]>, variable): void {
    moveItemInArray(variable.value.listParameters, event.previousIndex, event.currentIndex);
    if (event.previousIndex !== event.currentIndex) {
      this.updateOtherProperties('childvariable');
    }
  }

  drop(event: CdkDragDrop<string[]>): void {
    moveItemInArray(this.variableDeclarations.parameters, event.previousIndex, event.currentIndex);
    if (event.previousIndex !== event.currentIndex) {
      this.updateOtherProperties('variable');
    }
  }

  dropDelay(event: CdkDragDrop<string[]>, list): void {
    moveItemInArray(list, event.previousIndex, event.currentIndex);
  }

  checkDelayEntries(): void {
    if (this.selectedNode.obj.maxTries > -1) {
      if (this.selectedNode.obj.maxTries < (this.selectedNode.obj.retryDelays.length)) {
        this.selectedNode.obj.retryDelays.splice(this.selectedNode.obj.maxTries - 1, (this.selectedNode.obj.retryDelays.length + 1) - this.selectedNode.obj.maxTries);
      }
      if (this.selectedNode.obj.retryDelays.length === 0 && this.selectedNode.obj.maxTries != 0) {
        this.selectedNode.obj.retryDelays = [{value: ''}];
      }
    } else {
      this.selectedNode.obj.retryDelays = [{value: ''}];
    }
  }

  onTriesChange(): void {
    if (!this.selectedNode.obj.retryDelays || this.selectedNode.obj.retryDelays.length === 0) {
      this.selectedNode.obj.retryDelays = [{value: ''}];
    }
    if (this.selectedNode.obj.tries === 'limited') {
      this.checkDelayEntries();
    }
  }

  addAllDelay(): void {
    if (this.selectedNode.obj.maxTries > (this.selectedNode.obj.retryDelays.length - 1)) {
      const len = (this.selectedNode.obj.maxTries - (this.selectedNode.obj.retryDelays.length + 1));
      for (let i = 0; i < len; i++) {
        this.selectedNode.obj.retryDelays.push({value: '1m'});
      }
    }
  }

  addDelay(list): void {
    const param = {
      value: '1m',
    };
    if (list) {
      if (!this.coreService.isLastEntryEmpty(list, 'value', '')) {
        list.push(param);
      }
    }
  }

  removeDelay(index, list): void {
    list.splice(index, 1);
  }

  private isDisplayType(type): boolean {
    return type === 'String' || type === 'Number' || type === 'Boolean';
  }

  isDisplayEligible(variable): boolean {
    return !!(variable && variable.name && variable.value && this.isDisplayType(variable.value.type));
  }

  private getDisplayEligibleVariables(): any[] {
    return (this.variableDeclarations?.parameters || []).filter(variable => this.isDisplayEligible(variable));
  }

  hasDisplayEligibleVariable(): boolean {
    return this.getDisplayEligibleVariables().length > 0;
  }

  isAllDisplayChecked(): boolean {
    const list = this.getDisplayEligibleVariables();
    return list.length > 0 && list.every(variable => variable.value.display === true);
  }

  isDisplayIndeterminate(): boolean {
    const list = this.getDisplayEligibleVariables();
    const count = list.filter(variable => variable.value.display === true).length;
    return count > 0 && count < list.length;
  }

  onDisplayChecked(variable, checked: boolean): void {
    if (this.isTrash || !this.isDisplayEligible(variable)) {
      return;
    }
    this.setDisplay(variable, checked);
    this.updateOtherProperties('variable');
  }

  onAllDisplayChecked(checked: boolean): void {
    if (this.isTrash) {
      return;
    }
    this.getDisplayEligibleVariables().forEach(variable => this.setDisplay(variable, checked));
    this.updateOtherProperties('variable');
  }

  private setDisplay(variable, checked: boolean): void {
    // The flag is kept only when true - the JSON must not contain "display": false
    if (checked) {
      variable.value.display = true;
    } else {
      delete variable.value.display;
    }
  }

  removeVariable(index): void {
    this.variableDeclarations.parameters.splice(index, 1);
    this.updateOtherProperties('variable');
    if (this.data.deployed && !this.impactShown && this.isReferencedBy.schedules) {
      this.changeImpact();
    }
  }

  removeVariableFromList(list, index, flag = true): void {
    list.splice(index, 1);
    if (flag) {
      this.updateOtherProperties('variable');
    }
    if (this.data.deployed && !this.impactShown && this.isReferencedBy.schedules) {
      this.changeImpact();
    }
  }

  onKeyPress($event, isOrder = false): void {
    if ($event.which === '13' || $event.which === 13) {
      $event.preventDefault();
      if (!isOrder) {
        this.addVariable();
      }
    }
  }

  addResult(obj): void {
    const param = {
      name: '',
      value: ''
    };
    if (!obj.result) {
      obj.result = [];
    }
    if (!this.coreService.isLastEntryEmpty(obj.result, 'name', '')) {
      obj.result.push(param);
    }
  }

  removeResult(i, list): void {
    list.result.splice(i, 1);
  }

  isStringValid(data, form): void {
    delete data.invalid;
    if (form.invalid) {
      data.name = '';
      data.value = '';
    } else {
      let count = 0;
      this.selectedNode.obj.branches.forEach((item) => {
        for (let i in item.result) {
          if (item.result[i].name === data.name) {
            ++count;
          }
          if (count > 1) {
            data.invalid = true;
            form.control.setErrors({incorrect: true});
            break;
          }
        }
      });
    }
  }

  isForklistStringValid(data, form): void {
    delete data.invalid;
    if (form.invalid) {
      data.name = '';
      data.value = '';
    } else {
      let count = 0;
      for (let i in this.selectedNode.obj.result) {
        if (this.selectedNode.obj.result[i].name === data.name) {
          ++count;
        }
        if (count > 1) {
          data.invalid = true;
          form.control.setErrors({incorrect: true});
          break;
        }
      }
    }
  }

  addFacet(data: any, isList = false): void {
    const modal = this.modal.create({
      nzTitle: undefined,
      nzContent: FacetEditorComponent,
      nzClassName: isList ? 'sm' : 'lg',
      nzData: {
        data,
        isList,
        preferences: this.preferences
      },
      nzFooter: null,
      nzAutofocus: null,
      nzClosable: false,
      nzMaskClosable: false
    });
    modal.afterClose.subscribe(result => {
      if (result) {
        data.value = result.value;
        this.ref.markForCheck();
        this.updateOtherProperties('variable');
      }
    });
  }

  addList(data: any): void {
    this.addFacet(data, true);
  }

  changeSettings(evn): void {
    if (evn == 'unchanged') {
      delete this.selectedNode.obj.unsuccessful;
    } else {
      this.selectedNode.obj.unsuccessful = evn == 'unsuccessful';
    }
  }

  openEditor(data: any, type = 'default'): void {
    let modal;
    if (type === 'noticeBoardNames') {
      modal = this.modal.create({
        nzTitle: undefined,
        nzContent: NoticeBoardEditorComponent,
        nzClassName: 'lg',
        nzData: {
          boardTree: this.boardTree,
          data: data[type],
          object: data,
        },
        nzFooter: null,
        nzAutofocus: null,
        nzClosable: false,
        nzMaskClosable: false
      });
    } else {
      modal = this.modal.create({
        nzTitle: undefined,
        nzContent: ValueEditorComponent,
        nzClassName: 'lg',
        nzData: {
          data: data[type],
          object: data,
        },
        nzFooter: null,
        nzAutofocus: null,
        nzClosable: false,
        nzMaskClosable: false
      });
    }
    modal.afterClose.subscribe(result => {
      if (result) {
        if (data[type] !== result) {
          data[type] = result;
          this.ref.markForCheck();
          if (type !== 'noticeBoardNames') {
            this.updateOtherProperties('variable');
          }
        }
      }
    });
  }

  rename(inValid): void {
    if (this.data.id === this.workflow.id) {
      if (!inValid) {
        this.workflow.path = (this.workflow.path1 + (this.workflow.path1 === '/' ? '' : '/') + this.workflow.name);
        if (this.preferences.auditLog) {
          let comments = {
            radio: 'predefined',
            type: 'Workflow',
            operation: 'Rename',
            name: this.data.name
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
              this.renameWorkflow(result);
            } else {
              this.workflow.name = this.data.name;
              this.workflow.path = (this.data.path + (this.data.path === '/' ? '' : '/') + this.data.name);
              this.ref.markForCheck();
            }
          });
        } else {
          this.renameWorkflow();
        }
      } else {
        this.workflow.name = this.data.name;
        this.workflow.path = (this.data.path + (this.data.path === '/' ? '' : '/') + this.data.name);
        this.ref.markForCheck();
      }
    }
  }

  private renameWorkflow(comments: any = {}): void {
    const data = this.coreService.clone(this.data);
    const name = this.workflow.name;
    const obj: any = {
      path: (data.path + (data.path === '/' ? '' : '/') + data.name),
      objectType: this.objectType,
      newPath: name,
      auditLog: {}
    };
    this.coreService.getAuditLogObj(comments, obj.auditLog);
    this.coreService.post('inventory/rename', obj).subscribe({
      next: () => {
        if ((data.path + (data.path === '/' ? '' : '/') + data.name) === (this.data.path + (this.data.path === '/' ? '' : '/') + this.data.name)) {
          this.data.name = name;
        }
        data.name1 = name;
        this.dataService.reloadTree.next({rename: data});
      }, error: () => {
        this.workflow.name = this.data.name;
        this.workflow.path = (this.data.path + (this.data.path === '/' ? '' : '/') + this.data.name);
        this.ref.markForCheck();
      }
    });
  }


  // Returns true when the graph is rebuilt (its auto-save then stores the state).
  private reloadWorkflow(obj): boolean {
    this.closeMenu();
    const data = this.coreService.clone(this.workflow.configuration);
    this.modifyJSON(data, false, false);
    this.workflow.configuration = obj;
    this.copyId = [];
    this.updateToolbar('', null);

    let flag = false;
    if (this.workflow.configuration.jobs) {
      if (this.workflow.configuration.jobs && !isEmpty(this.workflow.configuration.jobs)) {
        const jobs = Object.entries(this.workflow.configuration.jobs).map(([k, v]) => {
          return {name: k, value: v};
        });
        if (!isEqual(JSON.stringify(this.jobs), JSON.stringify(jobs))) {
          this.jobs = jobs;
          flag = true;
        }
      }
    }
    let rebuilt = false;
    if (!isEqual(JSON.stringify(obj.instructions), JSON.stringify(data.instructions))) {
      this.updateXMLJSON(false);
      rebuilt = true;
    }
    if (this.selectedNode && this.selectedNode.job && flag) {
      let isCheck = true;
      for (const i in this.jobs) {
        if (this.jobs[i].name === this.selectedNode.job.jobName) {
          isCheck = false;
          this.dataService.reloadWorkflowError.next({change: {jobs: this.jobs, current: this.jobs[i]}});
          break;
        }
      }
      if (isCheck) {
        this.selectedNode = null;
      }
    }
    return rebuilt;
  }

  private getWorkflow(flag = false): void {
    if (this.selectedNode.obj.workflowName) {
      this.coreService.post('inventory/read/configuration', {
        path: this.selectedNode.obj.workflowName,
        withPositions: true,
        objectType: InventoryObject.WORKFLOW
      }).subscribe((conf: any) => {
        if (this.selectedNode && this.selectedNode.type === 'AddOrder') {
          this.selectedNode.obj.workflow = {
            orderPreparation: conf.configuration.orderPreparation,
            instructions: conf.configuration.instructions
          };
          if (flag) {
            this.selectedNode.obj.arguments = [];
          }
          this.positions = undefined;
          this.newPositions = undefined;
          this.blockPositions = undefined;
          this.blockPositionList = undefined;
          this.getPositions(this.selectedNode.obj.workflowName);
          this.updateArgumentList();
          this.ref.markForCheck();
        }
      });
    }
  }

  private getPositions(path): void {
    this.coreService.post('inventory/read/order/positions', {
      workflowPath: path
    }).subscribe({
      next: (res) => {
        this.positions = new Map();
        res.positions.forEach((item) => {
          this.positions.set(item.positionString, JSON.stringify(item.position));
        });

        this.blockPositions = new Map();
        this.blockPositionList = new Map();
        res.blockPositions.forEach((item) => {
          this.blockPositions.set(item.positionString, (item.position));
          this.blockPositionList.set(item.positionString, item.positions);
        });

        if (this.selectedNode?.obj) {
          let newPositions;
          if (this.selectedNode.obj.blockPosition) {
            if (isArray(this.selectedNode.obj.blockPosition)) {
              for (const [key, value] of this.blockPositions) {
                if (JSON.stringify(this.selectedNode.obj.blockPosition) === JSON.stringify(value)) {
                  this.selectedNode.obj.blockPosition = key;
                  break;
                }
              }
              if (this.blockPositionList.has(this.selectedNode.obj.blockPosition)) {
                newPositions = this.blockPositionList.get(this.selectedNode.obj.blockPosition);
                if (newPositions && isArray(newPositions)) {
                  this.newPositions = new Map();
                  newPositions.forEach((item) => {
                    this.newPositions.set(item.positionString, (item.position));
                  });
                }
              }
            }

          }
          if (this.selectedNode.obj.startPosition) {
            this.selectedNode.obj.startPosition = this.coreService.getPositionStr(this.selectedNode.obj.startPosition, newPositions, this.positions);
          }
          if (this.selectedNode.obj.endPositions) {
            this.selectedNode.obj.endPositions =
              this.selectedNode.obj.endPositions.map(pos => {
                return this.coreService.getPositionStr(pos, newPositions, this.positions);
              }).filter(pos => !!pos);
          }
        }
        this.ref.markForCheck();
      }
    });
  }

  updateEndNode(positions): void {
    positions.endPositions = [...positions.endPositions];
  }

  getNewPositions(positions): void {
    this.newPositions = undefined;
    if (positions) {
      this.newPositions = new Map();
      positions.forEach(item => {
        this.newPositions.set(item.positionString, (item.position));
      })
    }
  }

  createForkListVariables(): void {
    this.forkListVariableObj = {
      create: true,
      name: '',
      value: {
        type: 'List',
        listParameters: [
          {
            name: '',
            value: {
              type: 'String'
            }
          }
        ]
      }
    };
  }

  deleteForkListVariables(data): void {
    this.forkListVariables = this.forkListVariables.filter((item) => {
      return item.name !== data.name;
    });
    if (this.selectedNode.obj.children === data.name) {
      this.selectedNode.obj.children = '';
    }
    this.updateOtherProperties('variable');
  }

  editForkListVariables(data): void {
    this.forkListVariableObj = this.coreService.clone(data);
    this.forkListVariableObj.oldName = this.coreService.clone(data.name);
  }

  onSubmit(): void {
    let flag = true;
    for (const i in this.forkListVariables) {
      if (this.forkListVariableObj.create) {
        if (this.forkListVariables[i].name === this.forkListVariableObj.name) {
          this.forkListVariableObj.name = '';
          flag = false;
          break;
        }
      } else {
        if (this.forkListVariableObj.oldName === this.forkListVariables[i].name) {
          delete this.forkListVariableObj.oldName;
          this.forkListVariables[i] = this.coreService.clone(this.forkListVariableObj);
          for (const j in this.variableDeclarations.parameters) {
            if (this.forkListVariables[i].name === this.variableDeclarations.parameters[j].name) {
              this.variableDeclarations.parameters[j] = this.coreService.clone(this.forkListVariableObj);
              break;
            }
          }
          this.forkListVariableObj = {};
          this.updateOtherProperties('variable');
          break;
        }
      }
    }
    if (flag && this.forkListVariableObj.create) {
      delete this.forkListVariableObj.create;
      this.forkListVariables.push(this.coreService.clone(this.forkListVariableObj));
      this.variableDeclarations.parameters.push(this.coreService.clone(this.forkListVariableObj));
      this.selectedNode.obj.children = this.forkListVariableObj.name;
      this.selectedNode.obj.childToId = '';
      this.forkListVariableObj = {};
      this.updateOtherProperties('variable');
    }

  }

  cancel(): void {
    this.forkListVariableObj = {};
  }

  selectListForForkList(value): void {
    this.listOfParams = [];
    for (const i in this.forkListVariables) {
      if (this.forkListVariables[i].name === value) {
        if (this.forkListVariables[i].value && this.forkListVariables[i].value.listParameters) {
          this.listOfParams = this.forkListVariables[i].value.listParameters;
        }
        break;
      }
    }
  }

  private getListOfVariables(obj): void {
    this.forkListVariables = [];
    if (this.variableDeclarations.parameters && this.variableDeclarations.parameters.length > 0) {
      this.variableDeclarations.parameters.forEach((param) => {
        if (param.value && param.value.type === 'List') {
          this.forkListVariables.push(param);
        }
      });
    }
    if (obj.children) {
      this.selectListForForkList(obj.children);
    }
  }

  private updateXMLJSON(noConversion): void {
    this.closeMenu();
    if (!this.editor) {
      return;
    }
    const graph = this.editor.graph;
    this.selectedCellId = '';
    if (!isEmpty(this.workflow.configuration)) {
      if (noConversion) {
        this.workflowService.checkEmptyObjects(this.workflow.configuration, () => {
          this.updateWorkflow(graph, null);
        });
      } else {
        this.workflowService.convertTryToRetry(this.workflow.configuration, (jobMap) => {
          this.updateWorkflow(graph, jobMap);
        }, {}, {count: 0});
      }
    } else {
      this.reloadDummyXml(graph);
    }
  }

  private drawSegmentContainers(graph: any): void {
    if (this._isDrawingSegmentContainers) { return; }
    this._isDrawingSegmentContainers = true;
    try {
      // Pass 1: block scopes WITHOUT segment frames (old frames are still at
      // pre-layout positions), so Segment containers below can enclose them.
      if (this.blockScopeRenderer) {
        this.blockScopeRenderer.draw({includeSegmentFrames: false});
      }
      this._drawSegmentContainersImpl(graph);
    } finally {
      this._isDrawingSegmentContainers = false;
      // Pass 2: final block scopes, sized around the freshly built Segment frames.
      if (this.blockScopeRenderer) {
        this.blockScopeRenderer.draw();
      }
    }
  }

  private _drawSegmentContainersImpl(graph: any): void {
    const self = this;
    // Layout the last pass produced (set by WorkflowService.executeLayout).
    const layoutModel = graph.getModel();
    const indentedLayout = layoutModel.__blockLayoutMode === 'indented';
    const flowHorizontal = layoutModel.__blockLayoutDir
      ? layoutModel.__blockLayoutDir === 'horizontal' : self.isHorizontalFlow();
    const indentedTopDown = indentedLayout && !flowHorizontal;

    if (!graph || !graph.view) { return; }

    // Collect all cells recursively (handles Try→Catch nesting etc.)
    const allCells: any[] = [];
    const collectCells = (parent: any) => {
      const children = graph.getChildCells(parent) || [];
      for (const c of children) {
        allCells.push(c);
        if (graph.getModel().getChildCount(c) > 0) { collectCells(c); }
      }
    };
    collectCells(graph.getDefaultParent());

    const segCells = allCells.filter((c: any) => c.vertex && c.value?.tagName === 'Segment');

    const isDark = !(self.preferences?.theme === 'light' || self.preferences?.theme === 'lighter' || self.preferences?.theme === 'sandstone' || self.preferences?.theme === 'violet' || !self.preferences?.theme);
    const colorCode = isDark ? '#90CAF9' : '#1E88E5';
    const basePADDING = 10;
    const translate = graph.view.getTranslate();
    const scale = graph.view.getScale();

    const segInnerIdSets = new Map<string, Set<string>>();
    for (const sc of segCells) {
      let ec: any = allCells.find(
        (c: any) => c.vertex && c.value?.tagName === 'EndSegment'
          && c.value?.getAttribute('targetId') === sc.id
      );
      if (!ec) {
        const fv = new Set<string>([sc.id]);
        const fq: any[] = [];
        for (const e of (sc.edges || [])) {
          if (e.source?.id === sc.id && e.target && !fv.has(e.target.id)) { fq.push(e.target); }
        }
        while (fq.length > 0 && !ec) {
          const cur = fq.shift();
          if (!cur || fv.has(cur.id)) { continue; }
          fv.add(cur.id);
          if (cur.vertex && cur.value?.tagName === 'EndSegment') { ec = cur; break; }
          for (const e of (cur.edges || [])) {
            if (e.source?.id === cur.id && e.target && !fv.has(e.target.id)) { fq.push(e.target); }
          }
        }
      }
      const idSet = new Set<string>();
      if (ec) {
        const ie = (sc.edges || []).find((e: any) => e.source?.id === sc.id && e.target?.id !== ec.id);
        if (ie) {
          const bv = new Set<string>([sc.id, ec.id]);
          const bq: any[] = [ie.target];
          while (bq.length > 0) {
            const cur = bq.shift();
            if (!cur || bv.has(cur.id)) { continue; }
            bv.add(cur.id);
            if (cur.vertex) { idSet.add(cur.id); }
            for (const e of (cur.edges || [])) {
              if (e.source?.id === cur.id && e.target && !bv.has(e.target.id)) { bq.push(e.target); }
            }
          }
        }
      }
      segInnerIdSets.set(sc.id, idSet);
    }

    const segDepths = new Map<string, number>();
    for (const sc of segCells) {
      let depth = 0;
      for (const [otherId, otherIds] of segInnerIdSets) {
        if (otherId !== sc.id && otherIds.has(sc.id)) { depth++; }
      }
      segDepths.set(sc.id, depth);
    }

    const sortedSegCells = [...segCells].sort(
      (a, b) => (segDepths.get(b.id) ?? 0) - (segDepths.get(a.id) ?? 0)
    );

    graph.getModel().beginUpdate();
    try {
      const allExistingContainers = graph.getChildCells(graph.getDefaultParent())
        .filter((c: any) => c.value?.tagName === 'SegmentContainer');
      for (const c of allExistingContainers) {
        graph.getModel().remove(c);
      }
      this._segmentContainerCells = [];

      const remainingContainers = graph.getChildCells(graph.getDefaultParent())
        .filter((c: any) => c.value?.tagName === 'SegmentContainer');

      if (sortedSegCells.length === 0) { return; }

      const MIN_GAP = 10 * scale;
      const computedBoxMap = new Map<string, {bx: number; by: number; bw: number; bh: number}>();
      const computedBoxesThisPass: Array<{bx: number; by: number; bw: number; bh: number; segCellId: string}> = [];

      let segCellIdx = 0;
      for (const segCell of sortedSegCells) {
        let endCell = allCells.find(
          (c: any) => c.vertex && c.value?.tagName === 'EndSegment'
            && c.value?.getAttribute('targetId') === segCell.id
        );
        if (!endCell) {
          const fwdVisited = new Set<string>([segCell.id]);
          const fwdQueue: any[] = [];
          for (const e of (segCell.edges || [])) {
            if (e.source?.id === segCell.id && e.target && !fwdVisited.has(e.target.id)) {
              fwdQueue.push(e.target);
            }
          }
          while (fwdQueue.length > 0 && !endCell) {
            const curr = fwdQueue.shift();
            if (!curr || fwdVisited.has(curr.id)) { continue; }
            fwdVisited.add(curr.id);
            if (curr.vertex && curr.value?.tagName === 'EndSegment') {
              endCell = curr; break;
            }
            for (const e of (curr.edges || [])) {
              if (e.source?.id === curr.id && e.target && !fwdVisited.has(e.target.id)) {
                fwdQueue.push(e.target);
              }
            }
          }
        }
        if (!endCell) { continue; }

        const segState = graph.view.getState(segCell);
        if (!segState) { continue; }

        const isCollapsed = !!segCell.collapsed;

        const innerEntryEdge = (segCell.edges || []).find(
          (e: any) => e.source?.id === segCell.id && e.target?.id !== endCell.id
        );
        const isEmptySeg = !innerEntryEdge;

        const visited = new Set<string>([segCell.id, endCell.id]);
        const queue: any[] = [];
        if (!isEmptySeg && innerEntryEdge) { queue.push(innerEntryEdge.target); }
        const innerCells: any[] = [];
        while (queue.length > 0) {
          const curr = queue.shift();
          if (!curr || visited.has(curr.id)) { continue; }
          visited.add(curr.id);
          if (curr.vertex) { innerCells.push(curr); }
          for (const e of (curr.edges || [])) {
            if (e.source?.id === curr.id && e.target && !visited.has(e.target.id)) { queue.push(e.target); }
          }
        }

        const depth = segDepths.get(segCell.id) ?? 0;
        // Screen pixels, so scaled like everything else: the layout reserves this
        // padding in graph units (unscaled, the frames grew relative to the
        // workflow when zoomed out and crowded their neighbours).
        const PADDING = (basePADDING + depth * 6) * scale;
        const dashPattern = depth % 2 === 0 ? '8 4' : '4 4';

        const segLabel = segCell.value?.getAttribute?.('label') || segCell.value?.getAttribute?.('displayLabel') || '';

        let bx: number, by: number, bw: number, bh: number;

        if (isCollapsed) {
          let colMinX = segState.x;
          let colMaxX = segState.x + segState.width;
          let hasInnerExtent = false;

          for (const ic of innerCells) {
            const precomputed = computedBoxMap.get(ic.id);
            if (precomputed) {
              colMinX = Math.min(colMinX, precomputed.bx);
              colMaxX = Math.max(colMaxX, precomputed.bx + precomputed.bw);
              hasInnerExtent = true;
              continue;
            }
            // Block scope tint (Try/If/...) inside this Segment: keep the frame outside it.
            const blockBoxC = self.blockScopeRenderer ? self.blockScopeRenderer.getBox(ic.id) : undefined;
            if (blockBoxC) {
              colMinX = Math.min(colMinX, blockBoxC.x);
              colMaxX = Math.max(colMaxX, blockBoxC.x + blockBoxC.width);
              hasInnerExtent = true;
            }
            const st = graph.view.getState(ic);
            if (!st) { continue; }
            colMinX = Math.min(colMinX, st.x);
            colMaxX = Math.max(colMaxX, st.x + st.width);
            hasInnerExtent = true;
          }

          by = segState.y - PADDING;
          bh = Math.max(COLLAPSED_SEGMENT_HEIGHT * scale, segState.height + 2 * PADDING);

          if (hasInnerExtent) {
            bx = colMinX - PADDING;
            bw = (colMaxX - colMinX) + 2 * PADDING;
          } else {
            const collapsedWidth = WorkflowService.computeSegmentHeaderWidth(segLabel || 'Segment') * scale;
            if (indentedTopDown) {
              // Indented, top-down: the box starts just left of the start point and
              // extends right, so the arrow runs along its left part and the header
              // sits beside it (the layout reserves exactly this width).
              bx = segState.x + segState.width / 2 - COLLAPSED_SEGMENT_LEAD * scale;
              // Along the flow exactly the box the layout reserved (whatever the depth).
              by = segState.y - basePADDING * scale;
              bh = COLLAPSED_SEGMENT_HEIGHT * scale;
            } else {
              bx = segState.x + segState.width / 2 - collapsedWidth / 2;
            }
            bw = collapsedWidth;
          }
        } else {
          let minX = segState.x;
          let minY = segState.y;
          let maxX = segState.x + segState.width;
          let maxY = segState.y + segState.height;

          for (const ic of innerCells) {
            const precomputed = computedBoxMap.get(ic.id);
            if (precomputed) {
              minX = Math.min(minX, precomputed.bx);
              minY = Math.min(minY, precomputed.by);   // left-right: nested boxes can be above
              maxX = Math.max(maxX, precomputed.bx + precomputed.bw);
              maxY = Math.max(maxY, precomputed.by + precomputed.bh);
              continue;
            }
            // Block scope tint (Try/If/...) inside this Segment: keep the frame outside it.
            const blockBox = self.blockScopeRenderer ? self.blockScopeRenderer.getBox(ic.id) : undefined;
            if (blockBox) {
              minX = Math.min(minX, blockBox.x);
              minY = Math.min(minY, blockBox.y);
              maxX = Math.max(maxX, blockBox.x + blockBox.width);
              maxY = Math.max(maxY, blockBox.y + blockBox.height);
            }
            const st = graph.view.getState(ic);
            if (!st) { continue; }
            minX = Math.min(minX, st.x);
            minY = Math.min(minY, st.y);   // left-right: branches spread above the start point
            maxX = Math.max(maxX, st.x + st.width);
            maxY = Math.max(maxY, st.y + st.height);
          }

          const endState = graph.view.getState(endCell);
          if (endState) {
            maxY = Math.max(maxY, endState.y + endState.height);
          }

          bx = minX - PADDING;
          by = minY - PADDING;
          bw = (maxX - minX) + 2 * PADDING;
          bh = (maxY - minY) + 2 * PADDING;
        }

        for (const other of computedBoxesThisPass) {
          if (segInnerIdSets.get(segCell.id)?.has(other.segCellId)) { continue; }
          if (segInnerIdSets.get(other.segCellId)?.has(segCell.id)) { continue; }

          const xOverlap = bx < (other.bx + other.bw) && (bx + bw) > other.bx;
          const yOverlap = by < (other.by + other.bh) && (by + bh) > other.by;

          if (xOverlap && !yOverlap) {
            const gapFromTop = by - (other.by + other.bh);
            if (gapFromTop >= 0 && gapFromTop < MIN_GAP) {
              const deficit = MIN_GAP - gapFromTop;
              by += deficit;
              bh = Math.max(0, bh - deficit);
            }
            const gapFromBottom = other.by - (by + bh);
            if (gapFromBottom >= 0 && gapFromBottom < MIN_GAP) {
              bh = Math.max(0, bh - (MIN_GAP - gapFromBottom));
            }
          }
        }
        computedBoxMap.set(segCell.id, {bx, by, bw, bh});
        computedBoxesThisPass.push({bx, by, bw, bh, segCellId: segCell.id});

        const cellX = bx / scale - translate.x;
        const cellY = by / scale - translate.y;
        const cellW = bw / scale;
        const cellH = bh / scale;

        const doc = mxUtils.createXmlDocument();
        const cNode = doc.createElement('SegmentContainer');
        cNode.setAttribute('segmentId', segCell.id);
        if (segLabel) { cNode.setAttribute('label', segLabel); }
        const labelFontColor = isDark ? '#fafafa' : '#3d464d';
        // Collapsed header: centred on the box in the classic layouts. In the
        // indented layout the arrow runs through the start point, so keep the text
        // beside it: right of the arrow top-down, below it left-right.
        const collapsedAlign = !indentedLayout
          ? 'align=center;verticalAlign=middle;'
          : (flowHorizontal
            ? 'align=center;verticalAlign=bottom;spacingBottom=2;'
            : 'align=left;verticalAlign=middle;spacingLeft=' + (COLLAPSED_SEGMENT_LEAD + 10) + ';');
        const labelStyleStr = segLabel
          ? (isCollapsed
            ? collapsedAlign + 'fontSize=11;fontStyle=1;fontColor=' + labelFontColor + ';html=1;'
            : 'align=left;verticalAlign=top;spacingLeft=44;spacingTop=3;fontSize=11;fontStyle=1;fontColor=' + labelFontColor + ';html=1;')
          : 'noLabel=1;';
        const containerStyle = 'rounded=0;fillColor=none;strokeColor=' + colorCode +
          ';dashed=1;dashPattern=' + dashPattern + ';strokeWidth=1;pointerEvents=0;foldable=0;' + labelStyleStr;
        const containerCell = graph.insertVertex(
          graph.getDefaultParent(), null, cNode, cellX, cellY, cellW, cellH, containerStyle
        );

        graph.orderCells(true, [containerCell]);
        this._segmentContainerCells.push(containerCell);

        const edgesToToggle: any[] = [];
        if (innerEntryEdge) { edgesToToggle.push(innerEntryEdge); }
        for (const ic of innerCells) {
          for (const e of (ic.edges || [])) {
            if (!edgesToToggle.find((x: any) => x.id === e.id)) { edgesToToggle.push(e); }
          }
        }

        for (const e of (endCell.edges || [])) {
          if (e.target?.id === endCell.id) {
            if (!edgesToToggle.find((x: any) => x.id === e.id)) { edgesToToggle.push(e); }

            graph.setCellStyles(mxConstants.STYLE_ENDARROW, 'none', [e]);
          }
        }
        const displayValue = isCollapsed ? 'none' : '';
        for (const c of [...innerCells, ...edgesToToggle]) {
          const st = graph.view.getState(c);
          if (st) {
            if (st.node) { (st.node as any).style.display = displayValue; }
            if (st.text && st.text.node) { (st.text.node as any).style.display = displayValue; }
          }
        }
        // When collapsed, mxGraph re-attaches arrows from the hidden steps to the
        // Segment's start point and keeps drawing them with their labels. Hiding
        // the label via the DOM does not survive a redraw, so also use the style.
        // Decided per arrow when expanded: an arrow with a hidden end (re-attached
        // to a collapsed inner Segment) keeps its label hidden. Otherwise this
        // expanded Segment, drawn after its collapsed inner ones, showed their
        // labels again ("job-1-1-50" over the inner box's header).
        const labelledEdges = edgesToToggle.filter((e: any) => e && e.edge);
        if (labelledEdges.length > 0) {
          if (isCollapsed) {
            graph.setCellStyles(mxConstants.STYLE_NOLABEL, '1', labelledEdges);
          } else {
            const reattached = (e: any) => !graph.view.getState(e.source) || !graph.view.getState(e.target);
            const hide = labelledEdges.filter(reattached);
            const show = labelledEdges.filter((e: any) => !reattached(e));
            if (hide.length > 0) {
              graph.setCellStyles(mxConstants.STYLE_NOLABEL, '1', hide);
            }
            if (show.length > 0) {
              graph.setCellStyles(mxConstants.STYLE_NOLABEL, null, show);
            }
          }
        }
      }
    } finally {
      graph.getModel().endUpdate();
    }


    for (const segCell of segCells) {
      const existing = graph.getCellOverlays(segCell) || [];
      for (const o of existing) {
        if ((o as any)._isSegmentChevron) { graph.removeCellOverlay(segCell, o); }
      }
    }
  }

  private updateWorkflow(graph, jobMap): void {
    this.selectedNode = null;
    const scrollValue: any = {};
    const element = document.getElementById('graph');

    if (element) {
      scrollValue.scrollTop = element.scrollTop;
      scrollValue.scrollLeft = element.scrollLeft;
    }
    scrollValue.scale = graph.getView().getScale();
    graph.getModel().beginUpdate();
    try {
      graph.removeCells(graph.getChildCells(graph.getDefaultParent()), true);
      const mapObj = {nodeMap: this.nodeMap, jobMap};
      this.workflowService.createWorkflow(this.workflow.configuration, this.editor, mapObj);
      this.nodeMap = mapObj.nodeMap;
      // Lay out inside the same model update: mxGraph then renders the workflow
      // once, already positioned, instead of once at 0,0 and again after layout
      // (a full re-render each time, the main cost on large workflows).
      WorkflowService.executeLayout(graph, this.preferences);
    } finally {
      // Updates the display
      graph.getModel().endUpdate();
      this.drawSegmentContainers(graph);
      this.skipXMLToJSONConversion = true;
    }

    const _element = document.getElementById('graph');
    if (element) {
      if (scrollValue.scrollTop) {
        _element.scrollTop = scrollValue.scrollTop;
      }
      if (scrollValue.scrollLeft) {
        _element.scrollLeft = scrollValue.scrollLeft;
      }
    }
    if (scrollValue.scale && scrollValue.scale != 1) {
      graph.view.setScale(scrollValue.scale);
    }
  }

  /**
   * Reload dummy xml
   */
  private reloadDummyXml(graph: any): void {
    this.jobs = [];
    graph.getModel().beginUpdate();
    try {
      // Removes all cells
      graph.removeCells(graph.getChildCells(graph.getDefaultParent()), true);
      const doc = mxUtils.createXmlDocument();
      const defaultParent = graph.getDefaultParent();
      const startNode = doc.createElement('Process');
      startNode.setAttribute('title', 'start');
      const v1 = graph.insertVertex(defaultParent, null, startNode, 0, 0, WorkflowService.START_END_SIZE, WorkflowService.START_END_SIZE, 'ellipse;whiteSpace=wrap;html=1;aspect=fixed;dashed=1;shadow=0;opacity=70;');
      const mainNode = doc.createElement('Process');
      mainNode.setAttribute('title', 'dragAndDrop');
      const v2 = graph.insertVertex(defaultParent, null, mainNode, 0, 0, 200, 50, 'rectangle;whiteSpace=wrap;html=1;dashed=1;shadow=0;opacity=70;');
      const endNode = doc.createElement('Process');
      endNode.setAttribute('title', 'end');
      const v3 = graph.insertVertex(defaultParent, null, endNode, 0, 0, WorkflowService.START_END_SIZE, WorkflowService.START_END_SIZE, 'ellipse;whiteSpace=wrap;html=1;aspect=fixed;dashed=1;shadow=0;opacity=70;');
      graph.insertEdge(defaultParent, null, doc.createElement('Connector'), v1, v2, 'edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;exitX=0.5;exitY=1;entryX=0.5;entryY=0;jettySize=auto;orthogonalLoop=1;dashed=1;shadow=0;opacity=50;');
      graph.insertEdge(defaultParent, null, doc.createElement('Connector'), v2, v3, 'edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;exitX=0.5;exitY=1;entryX=0.5;entryY=0;jettySize=auto;orthogonalLoop=1;dashed=1;shadow=0;opacity=50;');

    } finally {
      // Updates the display
      graph.getModel().endUpdate();
      WorkflowService.executeLayout(graph, this.preferences);
      this.drawSegmentContainers(graph);
    }
  }

  private handleWindowEvents(): void {
    const self = this;
    /**
     * Changes the zoom on mouseWheel events
     */
    if (this.editor) {
      $('#graph').bind('mousewheel DOMMouseScroll', (event) => {
        if (this.editor) {
          if (event.ctrlKey) {
            event.preventDefault();
            if (event.originalEvent.wheelDelta > 0 || event.originalEvent.detail < 0) {
              this.editor.execute('zoomIn');
            } else {
              this.editor.execute('zoomOut');
            }
          }
        }
      });
    }

    const el = $.fn['show'];
    $.fn['show'] = function () {
      this.trigger('show');
      return el.apply(this, arguments);
    };

    const panel = $('.property-panel');
    const transitionCSS = {transition: 'none'};

    $('.sidebar-open', panel).click(() => {
      self.propertyPanelWidth = localStorage['propertyPanelWidth'] ? parseInt(localStorage['propertyPanelWidth'], 10) : 460;
      const outln = $('#outlineContainer');
      outln.css({...transitionCSS, right: self.propertyPanelWidth + 10 + 'px'});

      $('.graph-container').css({...transitionCSS, 'margin-right': self.propertyPanelWidth + 'px'});
      $('.toolbar').css({...transitionCSS, 'margin-right': (self.propertyPanelWidth - 12) + 'px'});
      $('.sidebar-close').css({...transitionCSS, right: self.propertyPanelWidth + 'px'});
      $('#property-panel').css({...transitionCSS, width: self.propertyPanelWidth + 'px'}).show();
      $('.sidebar-open').css({...transitionCSS, right: '-20px'});
      if (self.isHorizontalFlow()) {
        outln.css({width: $('.graph-container').width() + 'px'});
      }
      self.centered(true);
    });

    $('.sidebar-close', panel).click(() => {
      self.propertyPanelWidth = 0;
      const outln = $('#outlineContainer');
      outln.css({...transitionCSS, right: '10px'});
      $('.graph-container').css({...transitionCSS, 'margin-right': '0'});
      $('.toolbar').css({...transitionCSS, 'margin-right': '-12px'});
      $('.sidebar-open').css({...transitionCSS, right: '0'});
      $('#property-panel').css(transitionCSS).hide();
      $('.sidebar-close').css({...transitionCSS, right: '-20px'});
      if (self.isHorizontalFlow()) {
        outln.css({width: $('.graph-container').width() + 'px'});
      }
      self.centered(true);
    });

    if (window.innerWidth > 1024) {
      setTimeout(() => {
        $('.sidebar-open').click();
      }, 100);
    }
    self.checkGraphHeight();
  }

  private centered(flag = false): void {
    if (this.editor && this.editor.graph) {
      setTimeout(() => {
        if (flag) {
          this.workflowService.center(this.editor.graph);
        } else {
          this.actual();
        }
      }, 200);
    }
  }

  private loadConfig(): void {
    if (!(this.preferences.theme === 'light' || this.preferences.theme === 'lighter' || this.preferences.theme === 'sandstone' || this.preferences.theme === 'violet' || !this.preferences.theme)) {
      this.configXml = './assets/mxgraph/config/diagrameditor-dark.xml';
    }
  }

  private traversCells(node, graph): void {
    if (node === graph.getModel()) {
      const all = graph.getChildCells(graph.getDefaultParent());
    }

    let startNode;
    const nodes = [];
    const connections = [];
    const self = this;
    const jsonObject = {
      instructions: []
    };
    let jobMap = new Map();
    let arrOfJobs = [];

    function findFirstNode(data): void {
      for (const prop in node.cells) {
        if (node.cells[prop]?.value?.tagName === 'SegmentContainer') {
          continue; // decorative decorator, intentionally edge-less — never an orphan
        }
        if (!node.cells[prop]?.edge && node.cells[prop]?.edges?.length === 0) {
          node.cells[prop].setParent(graph.getDefaultParent());
          graph.removeCells([node.cells[prop]], true);
          continue;
        }
        if (node.cells[prop]?.value?.tagName === 'Job') {
          let name = node.cells[prop].getAttribute('jobName');
          let count = 1;
          if (jobMap.has(name)) {
            count = 2;
          }
          arrOfJobs.push(node.cells[prop])
          jobMap.set(name, count);
        }
        if (node.cells[prop].value && node.cells[prop].value.tagName && !node.cells[prop].value.tagName.match(/Connector/)
          && !node.cells[prop].value.tagName.match(/Connection/) && !node.cells[prop].value.tagName.match(/Process/)) {
          const incomingEdge = graph.getIncomingEdges(node.cells[prop]);
          let flag = false;
          if (incomingEdge && incomingEdge.length > 0) {
            if (incomingEdge[0].source && incomingEdge[0].source.value && incomingEdge[0].source.value.tagName === 'Process') {
              startNode = node.cells[prop];
              flag = true;
            }
          }
          if (!flag) {
            nodes.push(node.cells[prop]);
          }
        } else if (node.cells[prop].value && node.cells[prop].value.tagName === 'Connection') {
          if (node.cells[prop].source && node.cells[prop].source.value.tagName !== 'Process') {
            connections.push(node.cells[prop]);
          }
        }
      }
      if (startNode) {
        data.instructions.push(creatJSONObject(startNode, nodes));
        findNext(nodes, startNode, data);
      }
    }

    function getOutgoingEdges(cell): any {
      const outgoingEdges = [];
      for (let i = 0; i < connections.length; i++) {
        if (connections[i].source && connections[i].target && connections[i].target.value.tagName !== 'Process') {
          if (connections[i].source.id == cell.id) {
            outgoingEdges.push(connections[i]);
          }
        }
      }
      return outgoingEdges;
    }

    function getIncomingEdges(cell): any {
      const incomingEdges = [];
      for (let i = 0; i < connections.length; i++) {
        if (connections[i].target) {
          if (connections[i].target.id == cell.id) {
            incomingEdges.push(connections[i]);
          }
        }
      }
      return incomingEdges;
    }

    function findNext(list, firstNode, data): void {
      const outgoingEdges = getOutgoingEdges(firstNode);
      let isFound = false;
      let isCatch = false;
      for (const i in outgoingEdges) {
        if (outgoingEdges[i].target) {
          for (const j in list) {
            if (outgoingEdges[i].target.id == list[j].id) {
              startNode = list[j];
              list.splice(j, 1);
              if (!self.workflowService.checkClosingCell(startNode.value.tagName)) {
                isFound = true;
                if (startNode.value.tagName === 'Catch' && data.TYPE === 'Try') {
                  data.catch = {
                    id: startNode.id,
                    instructions: []
                  };
                } else {
                  const obj = creatJSONObject(startNode, list);
                  let flag = true;
                  if (data.catch) {
                    if (!isCatch) {
                      let edges = startNode.edges;
                      for (const x in edges) {
                        if (edges[x].getAttribute('displayLabel') === 'catch') {
                          isCatch = true;
                          flag = false;
                        }
                      }
                      if (!isCatch) {
                        let id = startNode.id;
                        if (self.workflowService.checkClosingCell(startNode.value.tagName)) {
                          const targetCell = graph.getModel().getCell(startNode.getAttribute('targetId'));
                          if (targetCell) {
                            edges = targetCell.edges;
                            id = targetCell.id;
                          }
                        }
                        for (const x in edges) {
                          if (edges[x].source && edges[x].target && edges[x].target.id == id) {
                            let sourceId = edges[x].source.id;
                            if (sourceId === data.catch.id) {
                              isCatch = true;
                              flag = false;
                            } else {
                              if (self.workflowService.checkClosingCell(edges[x].source.value.tagName)) {
                                const targetCell = graph.getModel().getCell(edges[x].source.getAttribute('targetId'));
                                if (targetCell) {
                                  sourceId = targetCell.id;
                                }
                              }
                              for (const y in data.catch.instructions) {
                                if (data.catch.instructions[y].id == sourceId) {
                                  isCatch = true;
                                  flag = false;
                                  break;
                                }
                              }
                            }
                            break;
                          }
                        }
                      }
                    } else {
                      const edges = getIncomingEdges(startNode);
                      let isFound2 = false;
                      for (const x in edges) {
                        if (edges[x].source && edges[x].source.id == data.id) {
                          isCatch = false;
                          isFound2 = true;
                        }
                      }
                      if (!isFound2) {
                        const outgoingEdges2 = getOutgoingEdges(startNode);
                        for (const x in outgoingEdges2) {
                          if (outgoingEdges2[x].target && outgoingEdges2[x].target.id == data.id) {
                            isCatch = false;
                          }
                        }
                      }
                    }
                  }

                  if (isCatch) {
                    if (data.catch) {
                      data.catch.instructions.push(obj);
                    }
                  } else {
                    if (flag) {
                      data.instructions.push(obj);
                    }
                  }
                }
              }
              break;
            }
          }
        }
      }
      if (list.length > 0 && isFound) {
        if (startNode && startNode.value && !self.workflowService.isInstructionCollapsible(startNode.value.tagName)) {
          findNext(list, startNode, data);
        }
      }
    }

    function traversForkList(list, obj, edge, branchObj, parent, endNode): void {
      let callAgain = false;
      for (const i in list) {
        if (list[i].value && ((list[i].getParent().id == parent.id) || (list[i].getAttribute('parentId') == parent.id) || (edge.target && list[i].id == edge.target.id) || (list[i].id == parent.getParent().id) || (self.workflowService.checkClosingCell(list[i].value.tagName)
          && parent.id == list[i].getAttribute('targetId')))) {
          if ((self.workflowService.checkClosingCell(list[i].value.tagName) && parent.id == list[i].getAttribute('targetId'))) {
            endNode.endNode = list[i];
          }
          const edges = getIncomingEdges(list[i]);
          let flag = false;
          for (const j in edges) {
            if (obj.lastId && edges[j].source && obj.lastId == edges[j].source.id) {
              obj.lastId = edges[j].target.id;
              flag = true;
              break;
            }
            if (!flag && edges[j].id == edge.id && edges[j].target) {
              obj.lastId = edges[j].target.id;
              flag = true;
              break;
            }
            if (!flag && obj.lastId && edges[j].source && self.workflowService.checkClosingCell(edges[j].source.value.tagName)) {
              if (obj.lastId == edges[j].source.getAttribute('targetId')) {
                flag = true;
                break;
              }
            }
            if (!flag) {
              if (edges[j].source && branchObj.instructions[branchObj.instructions.length - 1] && branchObj.instructions[branchObj.instructions.length - 1].id == edges[j].source.id) {
                flag = true;
                break;
              } else {
                if (obj.lastId && (self.workflowService.isSingleInstruction(list[i].value.tagName) || self.workflowService.isInstructionCollapsible(list[i].value.tagName))) {
                  if (edges[j].source && self.workflowService.checkClosingCell(edges[j].source.value.tagName)) {
                    if (branchObj.instructions[branchObj.instructions.length - 1].id === edges[j].source.getAttribute('targetId')) {
                      flag = true;
                      break;
                    }
                  }
                }
              }
            }
          }

          if (flag) {
            const cell = list[i];
            list.splice(i, 1);
            if (!self.workflowService.checkClosingCell(cell.value.tagName)) {
              branchObj.instructions.push(creatJSONObject(cell, list));
              callAgain = true;
              break;
            }
          }
        }
      }
      if (callAgain) {
        traversForkList(list, obj, edge, branchObj, parent, endNode);
      }
    }

    function traversForkInstruction(edge: any, obj: any, list: any, parent, main): void {
      if (!obj.branches) {
        obj.branches = [];
      }
      const result = edge.getAttribute('result');
      const branchObj = {
        id: edge.getAttribute('displayLabel'),
        result: result ? JSON.parse(result) : result,
        instructions: []
      };
      traversForkList(list, {lastId: ''}, edge, branchObj, parent, main);
      obj.branches.push(branchObj);
    }

    function traversIfList(list, obj, edge, data, parent, endNode): void {
      let callAgain = false;
      for (const i in list) {
        if (list[i].value && ((list[i].getParent().id == parent.id) || (list[i].getAttribute('parentId') == parent.id) || (edge.target && list[i].id == edge.target.id) || (list[i].id == parent.getParent().id) || (self.workflowService.checkClosingCell(list[i].value.tagName) && parent.id == list[i].getAttribute('targetId')))) {
          if (self.workflowService.checkClosingCell(list[i].value.tagName) && parent.id == list[i].getAttribute('targetId')) {
            endNode.endNode = list[i];
          }
          const edges = getIncomingEdges(list[i]);
          let flag = false;
          for (const j in edges) {
            if (obj.lastId && edges[j].source && edges[j].target && obj.lastId == edges[j].source.id) {
              obj.lastId = edges[j].target.id;
              flag = true;
              break;

            }
            if (!flag && edges[j].id == edge.id && edges[j].target) {
              obj.lastId = edges[j].target.id;
              flag = true;
              break;
            }
            if (!flag && obj.lastId && edges[j].source && self.workflowService.checkClosingCell(edges[j].source.value.tagName)) {
              if (obj.lastId == edges[j].source.getAttribute('targetId')) {
                flag = true;
                break;
              }
            }
            if (!flag && edges[j].source) {
              if (edge.getAttribute('displayLabel') === 'then' && data.then.instructions[data.then.instructions.length - 1]) {
                if (data.then.instructions[data.then.instructions.length - 1].id == edges[j].source.id) {
                  flag = true;
                  break;
                }
              } else if (edge.getAttribute('displayLabel') === 'else' && data.else.instructions[data.else.instructions.length - 1]) {
                if (data.else.instructions[data.else.instructions.length - 1].id == edges[j].source.id) {
                  flag = true;
                  break;
                }
              }
            }
          }
          if (flag) {
            const cell = list[i];
            list.splice(i, 1);
            if (!self.workflowService.checkClosingCell(cell.value.tagName)) {
              callAgain = true;
              if (edge.getAttribute('displayLabel') === 'then') {
                data.then.instructions.push(creatJSONObject(cell, list));
              } else if (edge.getAttribute('displayLabel') === 'else') {
                data.else.instructions.push(creatJSONObject(cell, list));
              }
            }
            break;
          }
        }
      }
      if (callAgain) {
        traversIfList(list, obj, edge, data, parent, endNode);
      }
    }

    function traversIfInstruction(edge: any, obj: any, list: any, parent, main): void {
      if (edge.getAttribute('displayLabel') === 'then') {
        if (!obj.then) {
          obj.then = {
            instructions: []
          };
        }
      } else if (edge.getAttribute('displayLabel') === 'else') {
        if (!obj.else) {
          obj.else = {
            instructions: []
          };
        }
      }

      traversIfList(list, {lastId: ''}, edge, obj, parent, main);
    }

    function createObject(cell: any): any {
      const obj: any = {
        id: cell.id,
        TYPE: cell.value.tagName
      };
      const attr = cell.value.attributes;
      for (const j in attr) {
        if (attr[j].name === 'blockPosition' || attr[j].name === 'startPosition' || attr[j].name === 'endPositions') {
          if (attr[j].value && typeof attr[j].value == 'string') {
            obj[attr[j].name] = JSON.parse(attr[j].value);
          }
          if (attr[j].name === 'endPositions' && isArray(obj[attr[j].name])) {
            obj[attr[j].name] = obj[attr[j].name].map((item) => {
              return isArray(item) ? item : JSON.parse((item))
            })
          } else {
            if (typeof obj[attr[j].name] == 'string') {
              obj[attr[j].name] = JSON.parse(obj[attr[j].name]);
            }
          }
        } else {
          if (attr[j].name && attr[j].value && attr[j].name !== 'displayLabel') {
            let val = attr[j].value;
            if ((attr[j].name === 'arguments' || attr[j].name === 'defaultArguments' || attr[j].name === 'outcome' || attr[j].name === 'result')) {
              val = val ? JSON.parse(val) : attr[j].name === 'outcome' ? {returnCode: 0} : {};
            } else if (attr[j].name === 'remainWhenTerminated' || attr[j].name === 'onlyOnePeriod' || attr[j].name === 'forceJobAdmission' || attr[j].name === 'stopOnFailure' || attr[j].name === 'joinIfFailed' || attr[j].name === 'skipIfNoAdmissionForOrderDay' || attr[j].name === 'uncatchable' || attr[j].name === 'unsuccessful') {
              val = val == 'true';
            } else if (obj.TYPE === 'PostNotices' && attr[j].name === 'noticeBoardNames') {
              val = val ? val.split(',') : '';
            }
            obj[attr[j].name] = val;
          }
        }
      }
      if (obj.TYPE === 'Job' && !obj.defaultArguments) {
        obj.defaultArguments = {};
      }
      return obj;
    }

    function creatJSONObject(cell: any, list: any[]): any {
      const obj = createObject(cell);
      if (self.workflowService.isInstructionCollapsible(cell.value.tagName)) {
        obj.isCollapsed = !!cell.collapsed;
        if (cell.value.tagName === 'If' || cell.value.tagName === 'Fork') {
          const edges = getOutgoingEdges(cell);
          const main = {endNode: ''};
          for (const j in edges) {
            if (cell.value.tagName === 'Fork') {
              traversForkInstruction(edges[j], obj, list, cell, main);
            } else {
              traversIfInstruction(edges[j], obj, list, cell, main);
            }
          }
          if (main && main.endNode) {
            startNode = main.endNode;
          }
        } else {
          obj.instructions = [];
          findNext(list, cell, obj);
        }
      }
      return obj;
    }

    findFirstNode(jsonObject);

    function traverseJSONObject(nodeId, obj, edge): boolean {
      let isMatch = false;

      function getObject(json): void {
        if (json.instructions) {
          for (let x = 0; x < json.instructions.length; x++) {
            if (json.instructions[x].id == nodeId) {
              if (json.instructions[x].instructions) {
                if (!json.instructions[x].then) {
                  if (json.instructions[x].TYPE === 'Try') {
                    json.instructions[x].instructions.push(obj);
                  } else {
                    json.instructions.splice(x + 1, 0, obj);

                  }
                } else {
                  json.instructions[x].instructions.push(obj);
                }

              } else {
                if (json.instructions[x].TYPE == 'If') {
                  if (edge.getAttribute('displayLabel') === 'then') {
                    if (!json.instructions[x].then) {
                      json.instructions[x].then = {
                        instructions: [obj]
                      };
                    }
                  } else if (edge.getAttribute('displayLabel') === 'else') {
                    if (!json.instructions[x].else) {
                      json.instructions[x].else = {
                        instructions: [obj]
                      };
                    }

                  } else if (edge.getAttribute('displayLabel') === 'endIf') {
                    json.instructions.splice(x + 1, 0, obj);
                  }
                } else if (json.instructions[x].TYPE == 'Fork') {
                  const result = edge.getAttribute('result');
                  if (json.instructions[x].branches && edge.getAttribute('displayLabel') === 'join') {
                    const branchObj = {
                      id: edge.getAttribute('displayLabel'),
                      result: result ? JSON.parse(result) : result,
                      instructions: [obj]
                    };
                    json.instructions[x].branches.push(branchObj);
                  } else if (edge.target.value.tagName === 'Join' || edge.source.value.tagName === 'Fork') {
                    if (!json.instructions[x].branches) {
                      json.instructions[x].branches = [];
                    }
                    const newBranch = {
                      id: edge.getAttribute('displayLabel'),
                      result: result ? JSON.parse(result) : result,
                      instructions: [obj]
                    };
                    json.instructions[x].branches.push(newBranch);
                  } else {
                    json.instructions.splice(x + 1, 0, obj);
                  }
                } else {
                  if (self.workflowService.isInstructionCollapsible(json.instructions[x].TYPE)) {
                    json.instructions[x].instructions = [(obj)];
                  } else {
                    json.instructions.splice(x + 1, 0, obj);
                  }

                }
              }
              isMatch = true;
              break;
            }
            if (json.instructions[x].instructions) {
              getObject(json.instructions[x]);
            }
            if (json.instructions[x].catch) {
              if (json.instructions[x].catch.id == nodeId) {
                if (!json.instructions[x].catch.instructions) {
                  json.instructions[x].catch.instructions = [];
                }
                json.instructions[x].catch.instructions.push(obj);
                break;
              }
              if (json.instructions[x].catch.instructions && json.instructions[x].catch.instructions.length > 0) {
                getObject(json.instructions[x].catch);
              }
            }
            if (json.instructions[x].then) {
              getObject(json.instructions[x].then);
            }
            if (json.instructions[x].else) {
              getObject(json.instructions[x].else);
            }
            if (json.instructions[x].elseCase) {
              getObject(json.instructions[x].elseCase);
            }
            if (json.instructions[x].branches) {
              for (let i = 0; i < json.instructions[x].branches.length; i++) {
                getObject(json.instructions[x].branches[i]);
              }
            }
            if (json.instructions[x].cases) {
              for (let i = 0; i < json.instructions[x].cases.length; i++) {
                getObject(json.instructions[x].cases[i].then);
              }
            }
          }
        }
      }

      getObject(jsonObject);
      return isMatch;
    }

    let lastCells = [];

    function checkRemainingNodes(node) {
      if (node.edges && node.edges.length > 0) {
        node.edges.forEach(edge => {
          if (edge.source && edge.source.id !== node.id) {
            let targetId = edge.source.id;
            const obj: any = createObject(node);
            if (obj.TYPE === 'Try') {
              obj.instructions = [];
              obj.catch = {
                id: (+(node.id) + 1) + '',
                instructions: []
              };
              delete obj.parentId;
            }
            const isMatch = traverseJSONObject(targetId, obj, edge);
            if (!isMatch) {
              if (self.workflowService.checkClosingCell(edge.source.value.tagName) && targetId != edge.source.getAttribute('targetId')) {
                targetId = edge.source.getAttribute('targetId');
                const isFound = traverseJSONObject(targetId, obj, edge);
                if (!isFound) {
                  lastCells.push(node);
                }
              } else {
                lastCells.push(node);
              }
            }
          }
        });
      }

    }

    if (nodes.length > 0) {
      nodes.forEach((node) => {
        if (!self.workflowService.checkClosingCell(node.value.tagName) && node.value.tagName !== 'Catch') {
          checkRemainingNodes(node);
        }
      });
    }

    if (lastCells.length > 0) {
      lastCells.forEach((node) => {
        checkRemainingNodes(node);
      });
    }

    const jobs = Array.from(jobMap.keys());
    arrOfJobs.forEach((cell) => {
      const jobName = cell.getAttribute('jobName');
      if (jobName && jobMap.get(jobName) == 2) {
        let colorCode = this.workflowService.calculateShades('90C7F5')[jobs.indexOf(jobName)];
        graph.setCellStyles(mxConstants.STYLE_FILLCOLOR, colorCode, [cell]);
        graph.setCellStyles(mxConstants.STYLE_STROKECOLOR, colorCode, [cell]);
      } else {
        graph.setCellStyles(mxConstants.STYLE_FILLCOLOR, '#90C7F5', [cell]);
        graph.setCellStyles(mxConstants.STYLE_STROKECOLOR, '#90C7F5', [cell]);
      }
    });

    if (jsonObject.instructions.length > 0) {
      this.workflow.configuration = this.coreService.clone(jsonObject);
    } else {

      const _wipeGraph = this.editor?.graph;
      const _hasRealContent = _wipeGraph && _wipeGraph.getChildCells(_wipeGraph.getDefaultParent())
        .some((c: any) => c.vertex && c.value?.tagName
          && !['Process', 'Connector', 'Connection', 'SegmentContainer'].includes(c.value.tagName));
      if (_hasRealContent) {
        console.warn('[SEGMENT DEBUG] xmlToJsonParser produced empty instructions but graph has real content -- keeping previous configuration, not wiping.');
      } else {
        this.workflow.configuration = {};
      }
    }
  }


  /**
   * Function: To convert Mxgraph xml to JSON (Web service response)
   */
  private xmlToJsonParser(): void {
    if (this.editor && this.editor.graph) {
      const graph = this.editor.graph;
      const model = graph.getModel();
      if (model.root) {
        try {
          this.traversCells(model, graph);
        } catch (e) {
          console.error('[SEGMENT DEBUG] traversCells threw:', e);
        }
      }
    }
    this.implicitSave = false;
  }

  private initEditorConf(editor, isXML, callFun, isNavigate?): void {
    if (!editor) {
      return;
    }
    const self = this;
    const graph = editor.graph;
    WorkflowService.hideTooltip(graph);
    let result: string;
    let dropTarget;
    let parentOfEdge;
    let movedTarget;
    let selectedCellsObj;
    let isVertexDrop = false;
    let dragStart = false;
    let dropTargetForPaste = null;
    let _iterateId = 0;
    const doc = mxUtils.createXmlDocument();
    if (!callFun && !isNavigate) {
      $('#toolbar').find('img').each(function (index) {
        if (index === 22 && !self.hasLicense) {
          $('#toolbar').find('hr').each(function (index) {
            if (index === 21) {
              $(this).hide();
            }
          });
          $(this).hide();
        }
        if (index === 24) {
          $(this).addClass('disable-link');
        }
      });
      if (!isXML) {
        /**
         * Variable: autoSaveThreshold
         *
         * Minimum amount of ignored changes before an autosave.
         */
        mxAutoSaveManager.prototype.autoSaveThreshold = 1;
        mxAutoSaveManager.prototype.autoSaveDelay = 5;
        mxGraph.prototype.cellsResizable = false;
        mxGraph.prototype.multigraph = false;
        mxGraph.prototype.allowDanglingEdges = false;
        mxGraph.prototype.cellsLocked = true;
        mxGraph.prototype.foldingEnabled = true;
        mxGraph.prototype.cellsCloneable = false;
        const origIsFoldingIcon = mxGraph.prototype.isFoldingIcon;
        mxGraph.prototype.isFoldingIcon = function (state: any) {
          if (state?.cell?.value?.tagName === 'Segment') { return false; }
          return origIsFoldingIcon.apply(this, arguments);
        };
        mxConstants.DROP_TARGET_COLOR = 'green';
        mxConstants.CURSOR_MOVABLE_VERTEX = 'move';
        mxConstants.VERTEX_SELECTION_DASHED = false;
        mxConstants.VERTEX_SELECTION_COLOR = '#0099ff';
        mxConstants.VERTEX_SELECTION_STROKEWIDTH = 2;
        mxUndoManager.prototype.size = 1;

        /**
         * Function: execute
         *
         * Resets the state of this handler and selects the current region
         * for the given event.
         */
        mxRubberband.prototype.execute = function (evt) {
          let rect = new mxRectangle(this.x, this.y, this.width, this.height);
          let cells = this.graph.selectRegion(rect, evt);
          if (cells && cells.length > 0) {
            let endNodes = [];
            cells = cells.filter((cell) => {
              if (self.workflowService.isInstructionCollapsible(cell.value.tagName)) {
                const targetId = self.nodeMap.get(cell.id);
                if (targetId) {
                  const lastCell = graph.getModel().getCell(targetId);
                  if (lastCell) {
                    endNodes.push(lastCell);
                  }
                }
              }
              return cell.vertex;
            })
            setTimeout(() => {
              graph.setSelectionCells([...cells, ...endNodes]);
            }, 1)
          }
        };

        /**
         * Function: mouseMove
         *
         * Handles the event by highlighting possible drop targets and updating the
         * preview.
         */
        mxGraphHandler.prototype.mouseMove = function (sender, me) {
          if (!me.isConsumed() && graph.isMouseDown && this.cell != null &&
            this.first != null && this.bounds != null && !this.suspended) {
            // Stops moving if a multitouch event is received
            if (mxEvent.isMultiTouchEvent(me.getEvent())) {
              this.reset();
              return;
            }
            if (!graph.getSelectionCell()) {
              let cell = me.getCell();
              if (cell && !self.workflowService.checkClosingCell(cell.value.tagName) && cell.value.tagName !== 'Process') {
                graph.setSelectionCell(cell)
              } else {
                return;
              }
            }
            let delta = this.getDelta(me);
            let tol = graph.tolerance;
            if (this.shape != null || this.livePreviewActive || Math.abs(delta.x) > tol || Math.abs(delta.y) > tol) {
              // Highlight is used for highlighting drop targets
              if (this.highlight == null) {
                this.highlight = new mxCellHighlight(this.graph,
                  mxConstants.DROP_TARGET_COLOR, 3);
              }

              let gridEnabled = graph.isGridEnabledEvent(me.getEvent());
              let cell = me.getCell();
              let hideGuide = true;
              let target = null;
              this.cloning = false;

              if (graph.isDropEnabled() && this.highlightEnabled) {
                // Contains a call to getCellAt to find the cell under the mouse
                target = graph.getDropTarget(this.cells, me.getEvent(), cell, false);
              }

              if (!target && cell) {
                let flag = true;
                for (let i in this.cells) {
                  if (this.cells[i].id == cell.id) {
                    flag = false;
                    break;
                  }
                }
                if (flag) {
                  target = cell;
                }
              }

              if (target?.value?.tagName === 'SegmentContainer') {
                const segId = target.value.getAttribute('segmentId');
                target = (segId ? graph.getModel().getCell(segId) : null) || target;
              }

              let state = graph.getView().getState(target);
              let highlight = false;
              if (state != null && (this.isValidDropTarget(target, me) || (target && target.value.tagName === 'Try'))) {
                if (this.target != target) {
                  this.target = target;
                  this.setHighlightColor(mxConstants.DROP_TARGET_COLOR);
                }
                highlight = true;
              } else {
                this.target = null;
              }
              if (self.droppedCell && self.droppedCell.target) {
                if (target && target.value && target.value.tagName == 'Fork') {
                  if (self.droppedCell.cells && self.droppedCell.cells[0].value) {
                    const edges = graph.getIncomingEdges(self.droppedCell.cells[0]);
                    let isFound = false;
                    for (let i in edges) {
                      if (edges[i].source && edges[i].source.id === target.id) {
                        isFound = true;
                        break;
                      }
                    }
                    if (!isFound) {
                      highlight = true;
                    } else {
                      self.droppedCell = null;
                      highlight = false;
                    }
                  }
                }
                if (!target && !cell) {
                  self.droppedCell = null;
                } else if (self.droppedCell && !self.droppedCell.type) {
                  if (target && cell && target.id !== cell.id) {
                    if (cell.value.tagName === 'Connection') {
                      let sourceId = cell.source.id;
                      let targetId = cell.target.id;
                      let isOutside = false;
                      if (self.workflowService.checkClosingCell(cell.source.value.tagName)) {
                        sourceId = cell.source.value.getAttribute('targetId');
                        isOutside = true;
                      } else if (cell.source.value.tagName === 'Process' && cell.source.getAttribute('title') === 'start') {
                        sourceId = 'start';
                      }
                      if (self.workflowService.checkClosingCell(cell.target.value.tagName)) {
                        targetId = cell.target.value.getAttribute('targetId');
                      } else if (cell.target.value.tagName === 'Process' && cell.target.getAttribute('title') === 'start') {
                        targetId = 'start';
                      }
                      self.droppedCell = {
                        target: {source: sourceId, target: targetId},
                        cells: self.movedCells,
                        type: cell.value.getAttribute('type'),
                        isOutside
                      };
                    } else {
                      self.droppedCell.target = cell.id;
                    }
                  }
                }
                if (this.cells.length > 0 && cell && this.cells[0].id != cell.id) {
                  if (target && target.id != cell.id) {
                    state = graph.getView().getState(cell);
                  }
                }
              }
              if (state != null && highlight && state.cell) {
                if (state.cell.value.tagName === 'Connection' || self.workflowService.isInstructionCollapsible(state.cell.value.tagName) || state.cell.value.tagName === 'Catch') {
                  if (state.cell.value.tagName !== 'Connection') {
                    if (state.cell.value.tagName !== 'Fork') {
                      const edges = graph.getOutgoingEdges(state.cell);
                      if ((state.cell.value.tagName !== 'If' && state.cell.value.tagName !== 'When' && edges.length === 1 && !self.workflowService.checkClosingCell(edges[0].target.value.tagName) &&
                          !(state.cell.value.tagName === 'Try' && edges[0].target.value.tagName === 'Catch'))
                        || (state.cell.value.tagName === 'If' && edges.length === 2) || (state.cell.value.tagName === 'When' && edges.length === 2)) {
                        this.setHighlightColor('#ff0000');
                      }
                    }
                  }
                } else {
                  this.setHighlightColor('#ff0000');
                }
                // Segment target: outline the whole container box (as the toolbar dragOver does),
                // not the 2x2 Segment anchor.
                let drawState = state;
                if (state.cell.value.tagName === 'Segment') {
                  const _cCell = (self._segmentContainerCells || []).find((c: any) =>
                    c.value?.getAttribute?.('segmentId') === state.cell.id
                  );
                  const _cSt = _cCell ? graph.getView().getState(_cCell) : null;
                  if (_cSt) { drawState = _cSt; }
                }
                this.highlight.highlight(drawState);
              } else {
                this.highlight.hide();
              }

              if (this.guide != null && this.useGuidesForEvent(me)) {
                delta = this.guide.move(this.bounds, delta, gridEnabled, false);
                hideGuide = false;
              } else {
                delta = this.graph.snapDelta(delta, this.bounds, !gridEnabled, false, false);
              }

              if (this.guide != null && hideGuide) {
                this.guide.hide();
              }

              // Constrained movement if shift key is pressed
              if (graph.isConstrainedEvent(me.getEvent())) {
                if (Math.abs(delta.x) > Math.abs(delta.y)) {
                  delta.y = 0;
                } else {
                  delta.x = 0;
                }
              }
              this.checkPreview();
              if (this.currentDx != delta.x || this.currentDy != delta.y) {
                this.currentDx = delta.x;
                this.currentDy = delta.y;
                this.updatePreview();
              }
            }
            this.updateHint(me);
            this.consumeMouseEvent(mxEvent.MOUSE_MOVE, me);
            // Cancels the bubbling of events to the container so
            // that the droptarget is not reset due to an mouseMove
            // fired on the container with no associated state.
            mxEvent.consume(me.getEvent());
          } else if ((this.isMoveEnabled() || this.isCloneEnabled()) && this.updateCursor && !me.isConsumed() &&
            (me.getState() != null || me.sourceState != null) && !graph.isMouseDown) {
            let cursor = graph.getCursorForMouseEvent(me);
            if (cursor == null && graph.isEnabled() && graph.isCellMovable(me.getCell())) {
              if (graph.getModel().isEdge(me.getCell())) {
                cursor = mxConstants.CURSOR_MOVABLE_EDGE;
              } else {
                cursor = mxConstants.CURSOR_MOVABLE_VERTEX;
              }
            }
            // Sets the cursor on the original source state under the mouse
            // instead of the event source state which can be the parent
            if (cursor != null && me.sourceState != null) {
              me.sourceState.setCursor(cursor);
            }
          }
        };

        /**
         * Function: createPreviewShape
         *
         * Creates the shape used to draw the preview for the given bounds.
         */
        mxGraphHandler.prototype.createPreviewShape = function (bounds) {
          let shape;
          this.cells = graph.getSelectionCells();
          self.movedCells = this.cells;
          if ((this.cells.length == 2 && !self.workflowService.checkClosingCell(this.cells[0].value.tagName) && !self.workflowService.checkClosingCell(this.cells[1].value.tagName)) ||
            (this.cells.length > 2)) {
            shape = new mxRectangleShape(bounds, null, this.previewColor);
            if (this.htmlPreview) {
              shape.dialect = mxConstants.DIALECT_STRICTHTML;
              shape.init(this.graph.container);
            } else {
              shape.dialect = (this.graph.dialect != mxConstants.DIALECT_SVG) ?
                mxConstants.DIALECT_VML : mxConstants.DIALECT_SVG;
              shape.init(this.graph.getView().getOverlayPane());
              shape.pointerEvents = false;

              // Workaround for artifacts on iOS
              if (mxClient.IS_IOS) {
                shape.getSvgScreenOffset = function () {
                  return 0;
                };
              }
            }
          } else {
            if (this.cells[0]?.value?.tagName === 'Segment' && !graph.getView().getState(this.cells[0])) {
              graph.view.validateCell(this.cells[0]);
            }
            const cellState0 = graph.getView().getState(this.cells[0]);
            if (cellState0) {
              const originalShape = cellState0.shape;
              this.pBounds = originalShape.bounds;
              if (this.cells[0].value.tagName === 'Job') {
                shape = new mxLabel(originalShape.bounds, null, originalShape.stroke, originalShape.strokewidth + 1);
                shape.image = originalShape.image;
              } else if (this.cells[0].value.tagName === 'If' || this.cells[0].value.tagName === 'When' || this.cells[0].value.tagName === 'Cycle' || this.cells[0].value.tagName === 'ElseWhen' || this.cells[0].value.tagName === 'Try' || this.cells[0].value.tagName === 'Retry') {
                shape = new mxRhombus(originalShape.bounds, null, originalShape.stroke, originalShape.strokewidth + 1);
              } else {
                shape = new mxImageShape(originalShape.bounds, self.workflowService.getStyleOfSymbol(this.cells[0].value.tagName, originalShape.image), null, originalShape.stroke + 1);
              }
              shape.isRounded = originalShape.isRounded;
              shape.gradient = originalShape.gradient;
              shape.boundingBox = originalShape.boundingBox;
              shape.style = originalShape.style;
              shape.dialect = (this.graph.dialect != mxConstants.DIALECT_SVG) ?
                mxConstants.DIALECT_VML : mxConstants.DIALECT_SVG;
              shape.init(this.graph.getView().getOverlayPane());
              shape.pointerEvents = false;
              // Workaround for artifacts on iOS
              if (mxClient.IS_IOS) {
                shape.getSvgScreenOffset = function () {
                  return 0;
                };
              }
            }
          }
          return shape;
        };

        if (this.preferences.theme !== 'light' && this.preferences.theme !== 'lighter' && this.preferences.theme !== 'sandstone' && this.preferences.theme !== 'violet' || !this.preferences.theme) {
          const style = graph.getStylesheet().getDefaultEdgeStyle();
          style[mxConstants.STYLE_FONTCOLOR] = '#ffffff';
          const style2 = graph.getStylesheet().getDefaultEdgeStyle();
          if (this.preferences.theme === 'blue-lt') {
            style2[mxConstants.STYLE_LABEL_BACKGROUNDCOLOR] = 'rgba(70, 82, 95, 0.6)';
          } else if (this.preferences.theme === 'blue') {
            style2[mxConstants.STYLE_LABEL_BACKGROUNDCOLOR] = 'rgba(50, 70, 90, 0.61)';
          } else if (this.preferences.theme === 'cyan') {
            style2[mxConstants.STYLE_LABEL_BACKGROUNDCOLOR] = 'rgba(29, 29, 28, 0.5)';
          } else if (this.preferences.theme === 'grey') {
            style2[mxConstants.STYLE_LABEL_BACKGROUNDCOLOR] = 'rgba(78, 84, 92, 0.62)';
          }
          mxGraph.prototype.collapsedImage = new mxImage('./assets/mxgraph/images/collapsed-white.png', 12, 12);
          mxGraph.prototype.expandedImage = new mxImage('./assets/mxgraph/images/expanded-white.png', 12, 12);
        } else {
          mxGraph.prototype.collapsedImage = new mxImage('./assets/mxgraph/images/collapsed.png', 12, 12);
          mxGraph.prototype.expandedImage = new mxImage('./assets/mxgraph/images/expanded.png', 12, 12);
        }

        // Enables snapping waypoints to terminals
        mxEdgeHandler.prototype.snapToTerminals = true;

        graph.setConnectable(false);
        graph.setHtmlLabels(true);
        graph.setEnabled(false);
        graph.setDisconnectOnMove(false);
        graph.collapseToPreferredSize = false;
        graph.constrainChildren = false;
        graph.extendParentsOnAdd = false;
        graph.extendParents = false;

        // Transfer initial focus to graph container for keystroke handling
        graph.container.focus();

        self.keyHandler = new mxKeyHandler(graph);

        // Handle Delete: delete key
        self.keyHandler.bindKey(46, function () {
          self.delete();
        });

        // Handle Undo: Ctrl + z
        self.keyHandler.bindControlKey(90, function () {
          self.undo();
        });

        // Handle Redo: Ctrl + y
        self.keyHandler.bindControlKey(89, function () {
          self.redo();
        });

        // Handle Copy: Ctrl + c
        self.keyHandler.bindControlKey(67, function () {
          self.copy(null);
        });

        // Handle Cut: Ctrl + x
        self.keyHandler.bindControlKey(88, function () {
          self.cut(null);
        });

        // Handle Cut: Ctrl + v
        self.keyHandler.bindControlKey(86, function (evt?: KeyboardEvent) {
          const target =
            dropTargetForPaste ||
            graph.getSelectionCell() ||
            graph.getDefaultParent();

          if (target) {
            createClickInstruction('paste', target);
            if (evt && evt.preventDefault) evt.preventDefault(); // stop browser default
          }
        });


        // Handle Cut: Ctrl + a
        self.keyHandler.bindControlKey(65, function () {
          selectAll()
        });

        // Handle Scroll to left: Arrow Left
        self.keyHandler.bindKey(37, function () {
          nudge(37);
        });

        // Handle Scroll to up: Arrow Up
        self.keyHandler.bindKey(38, function () {
          nudge(38);
        });

        // Handle Scroll to right: Arrow Right
        self.keyHandler.bindKey(39, function () {
          nudge(39);
        });

        // Handle Scroll to down: Arrow Down
        self.keyHandler.bindKey(40, function () {
          nudge(40);
        });

        // Handles cursor keys
        function nudge(keyCode) {
          const scale = graph.view.scale;
          const bounds = graph.getGraphBounds();
          if (keyCode == 37) {
            graph.view.setTranslate(bounds.x / scale - 40, bounds.y / scale);
          } else if (keyCode == 38) {
            graph.view.setTranslate(bounds.x / scale, bounds.y / scale - 40);
          } else if (keyCode == 39) {
            graph.view.setTranslate(bounds.x / scale + 40, bounds.y / scale);
          } else if (keyCode == 40) {
            graph.view.setTranslate(bounds.x / scale, bounds.y / scale + 40);
          }
        }

        let highlight = null;

        // Defines a new class for all icons
        function mxIconSet(state) {
          this.images = [];
          let img;
          if (state.cell && (self.workflowService.isSingleInstruction(state.cell.value.tagName) || self.workflowService.isInstructionCollapsible(state.cell.value.tagName))) {
            img = mxUtils.createImage('./assets/images/menu.svg');
            let x = state.x - (20 * state.shape.scale);
            let y = state.y - (8 * state.shape.scale);
            if (state.cell.value.tagName === 'Segment') {
              const _cCell = (self._segmentContainerCells || []).find((c: any) =>
                c.value?.getAttribute?.('segmentId') === state.cell.id
              );
              const _cSt = _cCell ? graph.view.getState(_cCell) : null;
              if (_cSt) {
                x = _cSt.x + 4;
                y = _cSt.y + 2;
              } else {
                y = y + (state.cell.geometry.height / 2 * state.shape.scale) - 4;
                x = x + 2;
              }
            } else if (state.cell.value.tagName !== 'Job') {
              y = y + (state.cell.geometry.height / 2 * state.shape.scale) - 4;
              x = x + 2;
            }
            img.style.left = (x + 5) + 'px';
            img.style.top = y + 'px';
            mxEvent.addListener(img, 'click',
              mxUtils.bind(this, function (evt) {
                self.node = {
                  cell: state.cell,
                  isCloseable: self.workflowService.isInstructionCollapsible(state.cell.value.tagName),
                  hasChildBlocks: self.childBlocks(graph, state.cell, false).length > 0
                };
                if (state.cell.value.tagName === 'Job') {
                  self.node.isJob = true;
                  for (let i in self.jobs) {
                    if (self.jobs[i].name === state.cell.getAttribute('jobName')) {
                      self.node.job = self.jobs[i].value;
                      if (self.jobs[i].value && self.jobs[i].value.jobTemplate && self.jobs[i].value.jobTemplate.hash) {
                        self.node.hasTemplate = true;
                      }
                      break;
                    }
                  }
                }
                if (self.menu) {
                  setTimeout(() => {
                    self.nzContextMenuService.create(evt, self.menu);
                  }, 0);
                }
                this.destroy();
              })
            );
          }
          if (img) {
            img.style.position = 'absolute';
            img.style.cursor = 'pointer';
            img.style.width = (18 * state.shape.scale) + 'px';
            img.style.height = (18 * state.shape.scale) + 'px';
            state.view.graph.container.appendChild(img);
            this.images.push(img);
            if (state.cell.value.tagName === 'Segment') {
              // Use SegmentContainer bounds for the hover overlay instead of Segment→EndSegment BFS bounds
              const _cCell = (self._segmentContainerCells || []).find((c: any) =>
                c.value?.getAttribute?.('segmentId') === state.cell.id
              );
              const _cSt = _cCell ? graph.view.getState(_cCell) : null;
              if (_cSt) {
                highlight = document.createElement('div');
                highlight.style.position = 'absolute';
                highlight.style.zIndex = '-1';
                highlight.style.left = _cSt.x + 'px';
                highlight.style.top = _cSt.y + 'px';
                highlight.style.width = _cSt.width + 'px';
                highlight.style.height = _cSt.height + 'px';
                highlight.style.backgroundColor = 'rgba(0, 0, 0, 0.4)';
                graph.container.appendChild(highlight);
              }
            } else {
              highlightDescendantVertices(state.cell);
            }
          }
        }


        let cell = null;
        mxIconSet.prototype.destroy = function () {
          if (this.images != null) {
            for (let i = 0; i < this.images.length; i++) {
              const img = this.images[i];
              img.parentNode.removeChild(img);
            }
          }
          if (highlight) {
            highlight.remove();
            highlight = null;
            if (cell?.parent) {
              const _state = graph.view.getState(cell.parent);
              // Hover enlarges the shape by 1.3; shrink back only if it is currently
              // larger than its normal drawn size (works for any shape size / zoom).
              if (_state && _state.shape && _state.shape.bounds.width > _state.width + 0.5) {
                _state.shape.bounds.x = _state.shape.bounds.x + (_state.shape.bounds.width - _state.shape.bounds.width / 1.3) / 2;
                _state.shape.bounds.y = _state.shape.bounds.y + (_state.shape.bounds.height - _state.shape.bounds.height / 1.3) / 2;
                _state.shape.bounds.width = _state.shape.bounds.width / 1.3;
                _state.shape.bounds.height = _state.shape.bounds.height / 1.3;
                _state.shape.reconfigure();
              }
            }
          }
          this.images = null;
        };

        function checkAllChilds(model, cell, obj) {
          const childCount = model.getChildCount(cell);

          if (childCount == 0) {
            const state = graph.view.getState(cell);
            if (state?.x) {
              if (obj.minX == null) {
                obj.minX = state.x;
              }
              if (state.x < obj.minX) {
                obj.minX = state.x;
              }
              if (((state.x + state.width) > obj.maxX) || obj.maxX == null) {
                obj.maxX = state.x + state.width;
              }
            }
          } else {
            for (let i = 0; i < childCount; i++) {
              const childCell = model.getChildAt(cell, i);
              if (model.isVertex(childCell)) {
                const state = graph.view.getState(childCell);
                if (!self.isHorizontalFlow()) {
                  if (state?.x) {
                    if (obj.minX == null) {
                      obj.minX = state.x;
                    }
                    if (state.x < obj.minX) {
                      obj.minX = state.x;
                    }
                    if (((state.x + state.width) > obj.maxX) || obj.maxX == null) {
                      obj.maxX = state.x + state.width;
                    }
                  }
                } else {
                  if (state?.y) {
                    if (obj.minX == null) {
                      obj.minX = state.y;
                    }
                    if (state.y < obj.minX) {
                      obj.minX = state.y;
                    }
                    if (((state.y + state.height) > obj.maxX) || obj.maxX == null) {
                      obj.maxX = state.y + state.height;
                    }
                  }
                }
                if (self.workflowService.isInstructionCollapsible(childCell.value.tagName)) {
                  checkAllChilds(model, childCell, obj);
                }
              }
            }
          }
        }

        function highlightDescendantVertices(parentCell) {
          const model = graph.getModel();
          let obj = {
            minX: null,
            maxX: null
          };
          checkAllChilds(model, parentCell, obj);


          const targetId = self.nodeMap.get(parentCell.id);
          if (targetId) {
            const lastCell = graph.getModel().getCell(targetId);
            const state = graph.view.getState(parentCell);
            const state2 = graph.view.getState(lastCell);
            if (self.isHorizontalFlow()) {
              if (((state2.y + state2.height) > obj.maxX) || obj.maxX == null) {
                obj.maxX = state2.y + state2.height;
              } else if (((state2.y) < obj.minX) || obj.minX == null) {
                obj.minX = state2.y;
              }
            } else {
              if (((state2.x + state2.width) > obj.maxX) || obj.maxX == null) {
                obj.maxX = state2.x + state2.width;
              } else if ((state2.x < obj.minX) || obj.minX == null) {
                obj.minX = state2.x;
              }
            }

            highlight = document.createElement('div');
            highlight.style.position = 'absolute';
            highlight.style.zIndex = -1;
            if (self.isHorizontalFlow()) {
              highlight.style.top = obj.minX - 10 + 'px';
              highlight.style.left = (state.x - 10) + 'px';
              highlight.style.height = (obj.maxX - obj.minX + 20) + 'px';
              highlight.style.width = (state2.x + state2.width - state.x + 20) + 'px';
            } else {
              highlight.style.left = obj.minX - 10 + 'px';
              highlight.style.top = (state.y - 10) + 'px';
              highlight.style.width = (obj.maxX - obj.minX + 20) + 'px';
              highlight.style.height = (state2.y + state2.height - state.y + 20) + 'px';
            }
            highlight.style.backgroundColor = 'rgba(0, 0, 0, 0.4)'; // Semi-transparent background
            graph.container.appendChild(highlight);

            if (parentCell.parent) {
              const _state = graph.view.getState(parentCell.parent);
              if (_state && _state.shape && _state.shape.bounds.width < 73) {
                cell = parentCell;
                _state.shape.bounds.x = _state.shape.bounds.x - (_state.shape.bounds.width * 1.3 - _state.shape.bounds.width) / 2;
                _state.shape.bounds.y = _state.shape.bounds.y - (_state.shape.bounds.height * 1.3 - _state.shape.bounds.height) / 2;
                _state.shape.bounds.width = _state.shape.bounds.width * 1.3;
                _state.shape.bounds.height = _state.shape.bounds.height * 1.3;
                _state.shape.reconfigure();
              }
            }
          }
        }

        /**
         * Function: isCellEditable
         *
         * Returns <isCellEditable>.
         */
        graph.isCellEditable = function () {
          return false;
        };

        // Suppress native mxGraph fold icon for Segment cells (Bug 1 & 2 fix)
        graph.getFoldingImage = function (state) {
          if (state && state.cell && state.cell.value?.tagName === 'Segment') {
            return null;
          }
          return mxGraph.prototype.getFoldingImage.apply(this, arguments);
        };

        /**
         * Function: isCellSelectable
         *
         * Returns <cellSelectable>.
         */
        graph.isCellSelectable = function (cell) {
          if (!cell || self.isTrash) {
            return false;
          }
          if (cell.value?.tagName === 'SegmentContainer') {
            return false;
          }
          if (cell.value?.tagName === 'EndSegment') {
            return false;
          }
          return !cell.edge;
        };


        // Changes fill color to red on mouseover
        graph.addMouseListener({
          currentState: null, previousStyle: null, currentHighlight: null, currentIconSet: null, hoveredContainerCell: null,
          mouseDown: function (sender, me) {
            if (self.isTrash) {
              return;
            }
            if (this.currentState != null) {

              this.dragLeave(me.getEvent(), this.currentState);
              this.currentState = null;
            }
          },
          mouseMove: function (sender, me) {
            if (self.isTrash) {
              return;
            }
            let cell = me.getCell();
            let matchedContainerCell: any = null;
            if (!cell) {
              const mx = me.getGraphX();
              const my = me.getGraphY();
              const sc = graph.view.scale;
              const ttx = graph.view.translate.x;
              const tty = graph.view.translate.y;
              for (const cCell of (self._segmentContainerCells || [])) {
                const geo = graph.getModel().getGeometry(cCell);
                if (!geo) { continue; }
                const sx = (geo.x + ttx) * sc;
                const sy = (geo.y + tty) * sc;
                const sw = geo.width * sc;
                const sh = geo.height * sc;
                if (mx >= sx && mx <= sx + sw && my >= sy && my <= sy + sh) {
                  const segId = cCell.value?.getAttribute?.('segmentId');
                  const segCell = segId ? graph.getModel().getCell(segId) : null;
                  if (segCell) { cell = segCell; matchedContainerCell = cCell; break; }
                }
              }
            }
            // Hover highlight: light fill when cursor is over a SegmentContainer's empty area.
            if (matchedContainerCell !== this.hoveredContainerCell) {
              if (this.hoveredContainerCell) {
                const prevSt = graph.view.getState(this.hoveredContainerCell);
                if (prevSt?.shape?.node) { (prevSt.shape.node as SVGElement).style.fill = ''; }
              }
              if (matchedContainerCell) {
                const cSt = graph.view.getState(matchedContainerCell);
                if (cSt?.shape?.node) { (cSt.shape.node as SVGElement).style.fill = 'rgba(0, 147, 212, 0.08)'; }
              }
              this.hoveredContainerCell = matchedContainerCell;
            }
            if (me.consumed && cell) {
              if (!self.display) {
                if (!self.isCellDragging && !dragStart) {
                  const selectedCells = graph.getSelectionCells();
                  if ((selectedCells.length == 2 && !self.workflowService.checkClosingCell(selectedCells[0].value.tagName) && !self.workflowService.checkClosingCell(selectedCells[1].value.tagName)) ||
                    (selectedCells.length > 2)) {

                  } else {
                    if (cell && self.workflowService.checkClosingCell(cell.value.tagName)) {
                      graph.clearSelection();
                      self.movedCells = [];
                      self.droppedCell = null;
                    } else {
                      if (selectedCells.length > 0 && selectedCells[0].id !== cell.id) {
                        graph.setSelectionCell(cell);
                      }
                    }
                  }
                }
                self.isCellDragging = true;
                if (self.movedCells.length > 0 && graph.getSelectionCell()) {
                  self.display = true;
                  $('#dropContainer2').show();
                  $('#toolbar-icons').hide();
                }
              }
            }
            if (this.currentState != null && me.getState() == this.currentState) {
              return;
            }
            let tmp = graph.view.getState(cell);
            // Ignores everything but vertices
            if (graph.isMouseDown) {
              tmp = null;
            }
            if ($('#toolbar').find('img.mxToolbarModeSelected').not('img:first-child')[0] || ((self.copyId.length > 0 || self.cutCell.length > 0) && dropTargetForPaste)) {
              if (!dropTargetForPaste) {
                if (tmp != this.currentState) {
                  if (this.currentState != null) {
                    this.dragLeave(me.getEvent(), this.currentState);
                  }
                  this.currentState = tmp;
                  if (this.currentState != null) {
                    this.dragEnter(me.getEvent(), this.currentState, cell);
                  }
                }
              }
            } else {
              if (this.currentIconSet != null) {
                this.currentIconSet.destroy(cell);
                this.currentIconSet = null;
              }
              if (tmp) {
                this.currentIconSet = new mxIconSet(tmp);
              }
              return;
            }
          },
          mouseUp: function (sender, me) {
            if (self.isTrash) {
              return;
            }
            if (self.isCellDragging) {
              self.isCellDragging = false;
              if (self.movedCells.length) {
                detachedInstruction(me.evt.target, self.movedCells);
              }
              self.movedCells = [];
              if (self.droppedCell && me.getCell()) {
                let _result = 'valid';
                let flag = checkNestedForkList(self.droppedCell);
                if (!flag) {
                  _result = 'inValid';
                }

                if (self.droppedCell.target && self.droppedCell.target.target && _result == 'inValid') {
                  self.updateXMLJSON(true);
                }
                if (_result === 'valid' && self.droppedCell.target && !self.droppedCell.target.target) {
                  const targetCell = graph.getModel().getCell(self.droppedCell.target);
                  if (self.droppedCell.cells && self.droppedCell.cells.length > 0) {
                    self.droppedCell.cells = self.droppedCell.cells.filter((cell) => {
                      return !self.workflowService.checkClosingCell(cell.value.tagName);
                    });
                    for (let i in self.droppedCell.cells) {
                      if (targetCell.getParent().id === self.droppedCell.cells[i].id) {
                        _result = 'inValid';
                      } else {
                        _result = checkValidTarget(graph.getModel().getCell(self.droppedCell.target), self.droppedCell.cells[i].value.tagName);
                      }
                      if (_result === 'inValid') {
                        break;
                      }
                    }
                  }
                }
                if (_result !== 'inValid') {
                  if (self.droppedCell.cells && self.droppedCell.cells.length > 0) {
                    let isExist = false;
                    for (let i in self.droppedCell.cells) {
                      const incomingEdge = graph.getIncomingEdges(self.droppedCell.cells[i]);
                      let flag = true;
                      for (let i in incomingEdge) {
                        if (incomingEdge[i].source && self.droppedCell.target === incomingEdge[i].source.id) {
                          flag = false;
                          break;
                        }
                      }
                      if (!flag) {
                        isExist = true;
                        break;
                      }
                    }
                    if (isExist) {
                      return;
                    }
                  }
                  rearrangeCell(self.droppedCell);
                }
                self.droppedCell = null;
              } else {
                self.storeJSON();
              }
            }
          },
          dragEnter: function (evt, state, cell) {
            if (state != null) {
              this.previousStyle = state.style;
              state.style = mxUtils.clone(state.style);
              if (state.style && !dragStart && $('#toolbar').find('img.mxToolbarModeSelected').not('img:first-child')[0]) {
                result = checkValidTarget(cell, $('#toolbar').find('img.mxToolbarModeSelected').not('img:first-child').attr('title'));
                if (result === 'valid' || result === 'select') {
                  this.currentHighlight = new mxCellHighlight(graph, 'green');
                  this.currentHighlight.highlight(state);
                } else if (result === 'inValid') {
                  this.currentHighlight = new mxCellHighlight(graph, '#ff0000');
                  this.currentHighlight.highlight(state);
                }
              }
              if (state.shape) {
                state.shape.apply(state);
                state.shape.redraw();
              }
              if (state.text != null) {
                state.text.apply(state);
                state.text.redraw();
              }
            }
          },
          dragLeave: function (evt, state) {
            if (state != null) {
              state.style = this.previousStyle;
              if (state.style && this.currentHighlight != null) {
                this.currentHighlight.destroy();
                this.currentHighlight = null;
              }
              if (state.shape) {
                state.shape.apply(state);
                state.shape.redraw();
              }

              if (state.text != null) {
                state.text.apply(state);
                state.text.redraw();
              }
            }
          }
        });

        function detachedInstruction(target, cells): void {
          if (target && target.getAttribute('class') === 'dropContainer' && cells && cells.length > 0) {
            self.droppedCell = null;

            if (cells[0].value.tagName === 'When') {

              const targetId = cells[0].parent.id;
              const matchedInstruction = findInstructionById(self.workflow.configuration.instructions, targetId);

              if (matchedInstruction) {
                const whenCount = matchedInstruction.instructions.filter(
                  (instruction) => instruction.TYPE === 'When'
                ).length;

                if (whenCount > 1) {
                  self.editor.graph.removeCells(cells, null);
                }
              }
            } else {
              self.editor.graph.removeCells(cells, null);
            }

          }


          self.display = false;
          $('#dropContainer2').hide();
          $('#toolbar-icons').show();
        }

        function findInstructionById(instructions, targetId) {
          for (const instruction of instructions) {
            if (instruction.id === targetId) {
              return instruction;
            }
            if (instruction.instructions && instruction.instructions.length > 0) {
              const found = findInstructionById(instruction.instructions, targetId);
              if (found) return found;
            }
          }
          return null;
        }

        /**
         * Function: Select all parent nodes
         */
        function selectAll() {
          const cells = graph.getModel().getChildren(graph.getDefaultParent());
          const filterCells = cells.filter(cell => {
            return cell.vertex && cell.value && cell.value.tagName !== 'Process';
          });
          graph.setSelectionCells(filterCells);
        }

        /**
         * Function: isCellMovable
         *
         * Returns true if the given cell is moveable.
         */
        graph.isCellMovable = function (cell) {
          if (cell.value && !self.isTrash) {
            return !cell.edge && cell.value.tagName !== 'Catch' && cell.value.tagName !== 'Process'
              && cell.value.tagName !== 'SegmentContainer'
              && !self.workflowService.checkClosingCell(cell.value.tagName);
          } else {
            return false;
          }
        };

        graph.moveCells = function (cells) {
          return cells;
        };

        const findSegmentCellForScreenPoint = (sx: number, sy: number): any => {
          const hits = (self._segmentContainerCells || []).filter((cCell: any) => {
            const st = graph.view.getState(cCell);
            return st && sx >= st.x && sx <= st.x + st.width && sy >= st.y && sy <= st.y + st.height;
          });
          if (hits.length === 0) { return null; }

          const hit = hits.reduce((a: any, b: any) => {
            const sa = graph.view.getState(a);
            const sb = graph.view.getState(b);
            return (sa.width * sa.height <= sb.width * sb.height) ? a : b;
          });
          const segId = hit.value?.getAttribute?.('segmentId');
          return segId ? graph.getModel().getCell(segId) : null;
        };

        const origUpdateMouseEvent = graph.updateMouseEvent;
        graph.updateMouseEvent = function (me: any, evtName: any) {
          const result = origUpdateMouseEvent.apply(this, arguments);
          // While dragging, a hit on the container's label (which still takes pointer events)
          // must resolve to the Segment like its empty area does, or moves treat the frame as target.
          const isContainerHitWhileDragging = this.isMouseDown &&
            me.getState()?.cell?.value?.tagName === 'SegmentContainer';
          if ((me.getState() == null || isContainerHitWhileDragging) && me.graphX != null && me.graphY != null) {
            const segCell = findSegmentCellForScreenPoint(me.graphX, me.graphY);
            if (segCell) {
              const segState = graph.view.getState(segCell);
              if (segState) { me.state = segState; }
            }
          }
          return result;
        };

        const origGetCellAt = graph.getCellAt;
        let _cellAtBeneathPass = false;
        graph.getCellAt = function (x, y, parent, vertices, edges, ignoreFn) {

          if (parent?.value?.tagName === 'SegmentContainer') { return null; }

          const cell = origGetCellAt.apply(this, arguments);

          if (!_cellAtBeneathPass && (cell == null || cell.value?.tagName === 'SegmentContainer')) {
            _cellAtBeneathPass = true;
            try {

              const cellBeneath = origGetCellAt.call(this, x, y, parent, vertices, edges,
                (state: any, px: number, py: number) =>
                  state?.cell?.value?.tagName === 'SegmentContainer' ||
                  (ignoreFn && ignoreFn(state, px, py))
              );
              if (cellBeneath) { return cellBeneath; }

              const segCell = findSegmentCellForScreenPoint(x, y);
              if (segCell) { return segCell; }
            } finally {
              _cellAtBeneathPass = false;
            }
          }

          return cell;
        };

        const fixSegmentStateOnEvent = (me: any): void => {
          if (me.getState() != null) { return; }
          const gx = me.getGraphX ? me.getGraphX() : me.graphX;
          const gy = me.getGraphY ? me.getGraphY() : me.graphY;
          if (gx == null || gy == null) { return; }
          const segCell = findSegmentCellForScreenPoint(gx, gy);
          if (segCell) {
            const segState = graph.view.getState(segCell);
            if (segState) {
              // mxGraph 4.2.2's mxMouseEvent has no setState(): set the property
              // getState() reads (use setState() where a newer version has it).
              if (typeof me.setState === 'function') {
                me.setState(segState);
              } else {
                me.state = segState;
              }
            }
          }
        };

        const origGraphHandlerMouseDown = mxGraphHandler.prototype.mouseDown;
        mxGraphHandler.prototype.mouseDown = function (sender: any, me: any) {
          fixSegmentStateOnEvent(me);
          return origGraphHandlerMouseDown.apply(this, arguments);
        };

        const origRubberbandMouseDown = mxRubberband.prototype.mouseDown;
        mxRubberband.prototype.mouseDown = function (sender: any, me: any) {
          fixSegmentStateOnEvent(me);
          return origRubberbandMouseDown.apply(this, arguments);
        };



        graph.dblClick = function (evt, cell) {
          if (cell != null && cell.vertex == 1) {
            if (self.workflowService.isInstructionCollapsible(cell.value.tagName) || self.workflowService.isSingleInstruction(cell.value.tagName)) {

              mxDragSource.prototype.currentHighlight = new mxCellHighlight(graph,
                (!(self.preferences.theme === 'light' || self.preferences.theme === 'lighter' || self.preferences.theme === 'sandstone' || self.preferences.theme === 'violet' || !self.preferences.theme) ? '#FF8000' : '#1171a6'), 2);
              // Highlights the drop target under the mouse
              if (mxDragSource.prototype.currentHighlight != null) {
                const state = graph.getView().getState(cell);
                if (state && state.cell) {
                  self.selectedCellId = cell.id;
                  mxDragSource.prototype.currentHighlight.highlight(state);
                }
              }
            }
          }
        };

        let count = 0, lastClickId = 0, time = 0;
        graph.click = function (me) {
          if (me.state?.cell?.id && me.state?.cell?.value?.tagName == 'Job') {
            if (count == 0) {
              lastClickId = me.state.cell.id;
              time = new Date().getTime();
            }
            if (me.state.cell.id === lastClickId) {
              if ((new Date().getTime() - 200) > 0) {
                ++count;
              } else {
                count = 0;
                lastClickId = 0;
              }
            } else {
              count = 0;
              lastClickId = 0;
            }
          } else {
            count = 0;
            lastClickId = 0;
          }
          if (count == 2) {
            mxDragSource.prototype.currentHighlight = new mxCellHighlight(graph,
              (!(self.preferences.theme === 'light' || self.preferences.theme === 'lighter' || self.preferences.theme === 'sandstone' || self.preferences.theme === 'violet' || !self.preferences.theme) ? '#FF8000' : '#1171a6'), 2);
            // Highlights the drop target under the mouse
            if (mxDragSource.prototype.currentHighlight != null) {
              const state = graph.getView().getState(me.state?.cell);
              if (state && state.cell) {
                self.selectedCellId = me.state?.cell.id;
                mxDragSource.prototype.currentHighlight.highlight(state);
              }
            }
          }
          if (me && self.selectedCellId) {
            const cell = graph.getModel().getCell(self.selectedCellId);
            if (mxDragSource.prototype.currentHighlight != null && cell) {
              const state = graph.getView().getState(cell);
              if (!me.state || (me.state?.cell?.id != cell.id)) {
                self.selectedCellId = '';
                if (state.style && mxDragSource.prototype.currentHighlight != null) {
                  mxDragSource.prototype.currentHighlight.destroy();
                  mxDragSource.prototype.currentHighlight = null;
                }
              }
            }
          }
          checkState();
          dropTargetForPaste = null;
          const evt = me.getEvent();
          let cell = me.getCell();
          const mxe = new mxEventObject(mxEvent.CLICK, 'event', evt, 'cell', cell);
          if (evt.target) {
            const str = evt.target.getAttribute('xlink:href');
            if (str && typeof str == 'string' && (str.match('expanded') || str.match('collapsed'))) {
              if (me.isConsumed()) {
                mxe.consume();
              }
              return;
            }
          }

          {
            const BORDER_HIT = 8;
            const gx = me.getGraphX();
            const gy = me.getGraphY();
            for (const cCell of (self._segmentContainerCells || [])) {
              const cSt = graph.view.getState(cCell);
              if (!cSt) { continue; }
              // A click on the frame's label (it starts 3px below the top edge)
              // is not a border click: it opens the properties (below).
              if (cSt.text?.node && evt.target && cSt.text.node.contains(evt.target)) { continue; }
              if (gx < cSt.x - BORDER_HIT || gx > cSt.x + cSt.width + BORDER_HIT) { continue; }
              if (gy < cSt.y - BORDER_HIT || gy > cSt.y + cSt.height + BORDER_HIT) { continue; }
              const interior = gx > cSt.x + BORDER_HIT && gx < cSt.x + cSt.width - BORDER_HIT
                            && gy > cSt.y + BORDER_HIT && gy < cSt.y + cSt.height - BORDER_HIT;
              if (interior) { continue; }
              const segId = cCell.value?.getAttribute?.('segmentId');
              const segCell = segId ? graph.getModel().getCell(segId) : null;
              if (segCell) {
                const geo = graph.getModel().getGeometry(segCell);
                if (geo && !geo.alternateBounds) {
                  const clonedGeo = geo.clone();
                  clonedGeo.alternateBounds = new mxRectangle(geo.x, geo.y, geo.width, geo.height);
                  graph.getModel().setGeometry(segCell, clonedGeo);
                }
                graph.foldCells(!graph.isCellCollapsed(segCell), false, [segCell], null, null);
                return;
              }
            }
          }

          if (cell?.value?.tagName === 'SegmentContainer') {
            // The frame itself was hit, e.g. its label: same as a click on the
            // frame's background, i.e. the Segment (property editor).
            const segId = cell.value.getAttribute?.('segmentId');
            cell = (segId ? graph.getModel().getCell(segId) : null) || null;
          }
          if (!cell) {
            const mx = me.getGraphX();
            const my = me.getGraphY();
            for (const cCell of (self._segmentContainerCells || [])) {
              const cSt = graph.view.getState(cCell);
              if (cSt && mx >= cSt.x && mx <= cSt.x + cSt.width && my >= cSt.y && my <= cSt.y + cSt.height) {
                const segId = cCell.value?.getAttribute?.('segmentId');
                const segCell = segId ? graph.getModel().getCell(segId) : null;
                if (segCell) { cell = segCell; break; }
              }
            }
          }
          if (cell && !dragStart) {
            const dom = $('#toolbar');
            if (dom.find('img.mxToolbarModeSelected').not('img:first-child')[0]) {
              const sourceCell = dom.find('img.mxToolbarModeSelected').not('img:first-child');
              if (result === 'valid' || evt.pointerType === 'touch') {
                const _result = checkValidTarget(cell, sourceCell.attr('src'));
                if (_result !== 'select') {
                  result = _result;
                }
              }
              if (sourceCell.attr('src') && sourceCell.attr('src').match(/paste/) && result == 'valid') {
                if (cell.value.tagName === 'Connection') {
                  let state = graph.getView().getState(cell);
                  if (state) {
                    this.currentHighlight = new mxCellHighlight(graph, 'green');
                    this.currentHighlight.highlight(state);
                    state.shape.redraw();
                  }
                } else if (self.workflowService.checkClosingCell(cell.value.tagName) || cell.value.tagName === 'Process') {
                  return;
                }
                dropTargetForPaste = cell;
                graph.setSelectionCell(cell);
                self.selectedNode = null;
                //mxToolbar.prototype.resetMode(true);
                return;
              } else {
                createClickInstruction(sourceCell.attr('src'), cell);
                mxToolbar.prototype.resetMode(true);
              }
            } else if ((self.inventoryConf.copiedInstuctionObject && self.inventoryConf.copiedInstuctionObject.length > 0) || self.cutCell.length > 0) {

              if (result == 'valid' || (self.inventoryConf.copiedInstuctionObject && self.inventoryConf.copiedInstuctionObject.length > 0) || self.cutCell.length > 0) {
                if (cell.value.tagName === 'Connection') {
                  let state = graph.getView().getState(cell);
                  if (state) {
                    this.currentHighlight = new mxCellHighlight(graph, 'green');
                    this.currentHighlight.highlight(state);
                    state.shape.redraw();
                  }
                  dropTargetForPaste = cell;
                  graph.setSelectionCell(cell);
                  self.selectedNode = null;
                  return;
                } else {
                  if (!self.workflowService.checkClosingCell(cell.value.tagName) && cell.value.tagName !== 'Process') {
                    dropTargetForPaste = cell;
                  }
                }
              }
            }
          } else {
            dragStart = false;
          }
          if (me.isConsumed()) {
            mxe.consume();
          }
          if (!cell || (cell && cell.value.tagName !== 'Connection')) {
            if (evt.target && evt.target.href && evt.target.getAttribute('xlink:href')) {
              if (evt.target.getAttribute('xlink:href').match('.png')) {
                return;
              }
            }
            if (!cell || !evt.ctrlKey) {
              graph.clearSelection();
            }
          }

          // Handles the event if it has not been consumed
          if (cell) {
            if (self.workflowService.checkClosingCell(cell.value.tagName)) {
              // Clicking a block's end (Try-End, If-End, Join, ...) selects the
              // block and shows its details, exactly like clicking its start.
              const opener = self.findBlockOpener(graph, cell);
              if (!opener) {
                return;
              }
              cell = opener;
            }
            let isProceed = true;
            if (evt.ctrlKey) {
              const cells = graph.getSelectionCells();
              for (let i in cells) {
                if (cells[i].id == cell.id) {
                  graph.removeSelectionCell(cells[i]);
                  if (self.workflowService.isInstructionCollapsible(cell.value.tagName)) {
                    graph.removeSelectionCell(graph.getModel().getCell(self.nodeMap.get(cell.id)));
                  }
                  isProceed = false;
                  break;
                }
              }
            }
            if (isProceed) {
              if (self.workflowService.isSingleInstruction(cell.value.tagName) || self.workflowService.isInstructionCollapsible(cell.value.tagName)) {
                if (!evt.ctrlKey) {
                  graph.setSelectionCell(cell);
                } else {
                  const cells = graph.getSelectionCells();
                  if (cells && cells.length > 0) {
                    if (cells[0]?.getParent()?.id !== cell.getParent().id) {
                      let parentCell = {cell: cell.getParent()};
                      checkParentRecursively(parentCell, cells[0]);
                      cell = parentCell.cell;
                    }
                  }
                  graph.addSelectionCell(cell);
                }
                if (self.workflowService.isInstructionCollapsible(cell.value.tagName)) {
                  const targetId = self.nodeMap.get(cell.id);
                  if (targetId) {
                    const lastCell = graph.getModel().getCell(targetId);
                    if (lastCell) {
                      graph.addSelectionCell(graph.getModel().getCell(targetId));
                    }
                  }
                }
              }
            }
          }
          if (!evt.ctrlKey) {
            customizedChangeEvent();
          } else {
            selectionChanged();
          }
          self.closeMenu();
        };

        function checkParentRecursively(parentCell, selectedCell): void {
          if (parentCell && parentCell.cell) {
            const parent = parentCell.cell.getParent();
            if (parent && parent.id !== selectedCell.getParent()?.id) {
              parentCell.cell = parent;
              checkParentRecursively(parentCell, selectedCell);
            }
          }
        }

        /**
         * Function: resetMode
         *
         * Selects the default mode and resets the state of the previously selected
         * mode.
         */
        mxToolbar.prototype.resetMode = function (forced) {
          if (forced) {
            $('#toolbar').find('img:first-child').click();
            this.selectedMode = undefined;
          }
          if ((forced || !this.noReset) && this.selectedMode != this.defaultMode) {
            this.selectMode(this.defaultMode, this.defaultFunction);
          }
        };


        graph.convertValueToString = function (cell) {
          return self.workflowService.convertValueToString(cell, graph, self.jobs);
        };

        graph.getTooltipForCell = function (cell) {
          return self.workflowService.getTooltipForCell(cell);
        };


        const findNearestInnerCellInSegment = (segCell: any, x: number, y: number): any => {
          const endSegId = self.nodeMap?.get(segCell.id);
          const endSegCell = endSegId ? graph.getModel().getCell(endSegId) : null;
          const entryEdge = (segCell.edges || []).find((e: any) =>
            e.source?.id === segCell.id && e.target && e.target.id !== endSegCell?.id
          );
          if (!entryEdge?.target) { return null; }

          let best: any = null;
          let bestDist = Infinity;
          const consider = (cand: any): void => {
            if (!cand) { return; }
            const st = graph.view.getState(cand);
            if (!st) { return; }
            const dx = Math.max(st.x - x, 0, x - (st.x + st.width));
            const dy = Math.max(st.y - y, 0, y - (st.y + st.height));
            const d = Math.sqrt(dx * dx + dy * dy);
            if (d < bestDist) { bestDist = d; best = cand; }
          };

          consider(entryEdge);

          const boundary = new Set<string>([segCell.id, endSegCell?.id].filter(Boolean));
          const seenCells = new Set<string>();
          const seenEdges = new Set<string>();
          const queue: any[] = [entryEdge.target];

          while (queue.length > 0) {
            const curr = queue.shift();
            if (!curr || seenCells.has(curr.id)) { continue; }
            seenCells.add(curr.id);
            consider(curr);
            for (const e of (curr.edges || [])) {
              if (e.source?.id !== curr.id || !e.target) { continue; }
              if (!seenEdges.has(e.id)) {
                seenEdges.add(e.id);
                consider(e);
              }
              if (!boundary.has(e.target.id) && !seenCells.has(e.target.id)) {
                queue.push(e.target);
              }
            }
          }
          return best;
        };

        const origGetDropTarget = mxDragSource.prototype.getDropTarget;
        mxDragSource.prototype.getDropTarget = function (graph, x, y, evt) {
          const target = origGetDropTarget.apply(this, arguments);

          if (target && target.value?.tagName === 'Segment') {

            const segState = graph.view.getState(target);
            const isDirectHeaderHit = segState &&
              x >= segState.x && x <= segState.x + segState.width &&
              y >= segState.y && y <= segState.y + segState.height;

            if (!isDirectHeaderHit) {
              const hasInstruction = (target.edges || []).some((e: any) =>
                e.source?.id === target.id && e.target &&
                !self.workflowService.checkClosingCell(e.target.value?.tagName)
              );
              if (hasInstruction) {
                const nearest = findNearestInnerCellInSegment(target, x, y);
                if (nearest) { return nearest; }
              }
            }
          }

          if (target && target.value?.tagName === 'SegmentContainer') {
            const segId = target.value.getAttribute('segmentId');
            const segCell = segId ? graph.getModel().getCell(segId) : null;
            if (segCell) { return segCell; }
          }
          return target;
        };

        mxDragSource.prototype.dragOver = function (_graph, evt) {
          dragStart = true;
          const offset = mxUtils.getOffset(_graph.container);
          const origin = mxUtils.getScrollOrigin(_graph.container);
          let x = mxEvent.getClientX(evt) - offset.x + origin.x - _graph.panDx;
          let y = mxEvent.getClientY(evt) - offset.y + origin.y - _graph.panDy;

          if (_graph.autoScroll && (this.autoscroll == null || this.autoscroll)) {
            _graph.scrollPointToVisible(x, y, _graph.autoExtend);
          }
          if ($('#toolbar').find('img.mxToolbarModeSelected').not('img:first-child')[0]) {
            mxToolbar.prototype.resetMode(true);
          }
          checkState();
          if (this.currentHighlight != null && _graph.isDropEnabled()) {
            this.currentDropTarget = this.getDropTarget(_graph, x, y, evt);
            let state = _graph.getView().getState(this.currentDropTarget);
            if (this.currentDropTarget?.value?.tagName === 'Segment') {
              const _cCell = (self._segmentContainerCells || []).find((c: any) =>
                c.value?.getAttribute?.('segmentId') === this.currentDropTarget.id
              );
              const _cSt = _cCell ? _graph.getView().getState(_cCell) : null;
              if (_cSt) { state = _cSt; }
            }
            if (state && state.cell) {
              result = checkValidTarget(state.cell, this.dragElement.getAttribute('src'));
              this.currentHighlight.highlightColor = result === 'inValid' ? '#ff0000' : 'green';
              if (result === 'return') {
                return;
              }
            }
            this.currentHighlight.highlight(state);
          }

          // Updates the location of the preview
          if (this.previewElement != null) {
            if (this.previewElement.parentNode == null) {
              _graph.container.appendChild(this.previewElement);
              this.previewElement.style.zIndex = '3';
              this.previewElement.style.position = 'absolute';
            }

            const gridEnabled = this.isGridEnabled() && _graph.isGridEnabledEvent(evt);
            let hideGuide = true;

            // Grid and guides
            if (this.currentGuide != null && this.currentGuide.isEnabledForEvent(evt)) {
              // HTML preview appears smaller than SVG preview
              const w = parseInt(this.previewElement.style.width, 10);
              const h = parseInt(this.previewElement.style.height, 10);
              const bounds = new mxRectangle(0, 0, w, h);
              let delta = new mxPoint(x, y);
              delta = this.currentGuide.move(bounds, delta, gridEnabled);
              hideGuide = false;
              x = delta.x;
              y = delta.y;
            } else if (gridEnabled) {
              const scale = _graph.view.scale;
              const tr = _graph.view.translate;
              const off = _graph.gridSize / 2;
              x = (_graph.snap(x / scale - tr.x - off) + tr.x) * scale;
              y = (_graph.snap(y / scale - tr.y - off) + tr.y) * scale;
            }

            if (this.currentGuide != null && hideGuide) {
              this.currentGuide.hide();
            }

            if (this.previewOffset != null) {
              x += this.previewOffset.x;
              y += this.previewOffset.y;
            }
            this.previewElement.style.left = Math.round(x) + 'px';
            this.previewElement.style.top = Math.round(y) + 'px';
            this.previewElement.style.visibility = 'visible';
          }
          this.currentPoint = new mxPoint(x, y);
        };

        function validationCheck(drpTargt, title, msg): boolean {
          let flag1 = false;
          if (drpTargt.edges && drpTargt.edges.length) {
            for (let i = 0; i < drpTargt.edges.length; i++) {
              let endTagName = 'End' + drpTargt.edges[i].source.value.tagName;
              if (drpTargt.edges[i].target.value.tagName === endTagName || (drpTargt.edges[i].target.value.tagName === 'EndElse' && endTagName === 'EndElseWhen')) {
                flag1 = true;
                break;
              }
            }
          }
          if (!flag1) {
            self.translate.get('workflow.message.otherInstructionValidationError').subscribe(translatedValue => {
              msg = translatedValue;
            });
            self.toasterService.error(msg, title + '!!');
          }
          return flag1;
        }

        /**
         * Check the drop target on drop event
         */
        mxDragSource.prototype.drop = function (_graph, evt, drpTargt, x, y) {
          parentOfEdge = null;
          dropTarget = null;
          movedTarget = null;
          selectedCellsObj = null;
          let flag = false;
          let dragElement = null;
          if (drpTargt) {
            let check = false;
            let title = '';
            let msg = '';
            self.translate.get('workflow.message.invalidTarget').subscribe(translatedValue => {
              title = translatedValue;
            });
            if (drpTargt.value && self.workflowService.checkClosingCell(drpTargt.value.tagName)) {
              self.toasterService.error(msg, title + '!!');
              return;
            }
            if (this.dragElement && this.dragElement.getAttribute('src')) {

              dragElement = this.dragElement.getAttribute('src');
              if (dragElement.match('fork-list') && drpTargt.value.tagName === 'Connection') {
                let flag = checkNestedForkList(drpTargt);
                if (!flag) {
                  return;
                }
              } else if ((drpTargt.value.tagName === 'ForkList' || drpTargt.value.tagName === 'StickySubagent') && dragElement.match('fork.')) {
                self.toasterService.error(msg, title + '!!');
                return;
              }
              if (drpTargt.value.tagName === 'Connection') {
                if ((drpTargt.source.value.tagName === 'ForkList' || drpTargt.source.value.tagName === 'StickySubagent') && dragElement.match('fork.')) {
                  self.toasterService.error(msg, title + '!!');
                  return;
                }
              }
              if (drpTargt.value.tagName === 'Process' && (dragElement.match('when') || (dragElement.match('elseWhen')))) {
                self.translate.get('workflow.message.invalidwhenInstructionsSelected').subscribe(translatedValue => {
                  msg = translatedValue;
                });
                self.toasterService.error(msg, title + '!!');
                return;
              }
              if ((drpTargt.value.tagName != 'CaseWhen' && drpTargt.value.tagName != 'Connection') && (dragElement.match('when') || dragElement.match('elseWhen'))) {
                return
              }
              if (dragElement.match('fork') || dragElement.match('retry') || dragElement.match('cycle') || dragElement.match('lock') || dragElement.match('options') || dragElement.match('segment') || dragElement.match('admissionTime') || dragElement.match('try') || dragElement.match('if')) {
                const selectedCell = graph.getSelectionCell();

                if (selectedCell) {
                  const cells = graph.getSelectionCells();
                  if (cells.length > 1) {
                    selectedCellsObj = isCellSelectedValid(cells);
                    if (selectedCellsObj.invalid) {
                      self.translate.get('workflow.message.invalidInstructionsSelected').subscribe(translatedValue => {
                        msg = translatedValue;
                      });
                      self.toasterService.error(msg, title + '!!');
                      return;
                    }
                  }
                  if (selectedCell.id === drpTargt.id || (selectedCellsObj && selectedCellsObj.ids && selectedCellsObj.ids.length > 0 && selectedCellsObj.ids.indexOf(drpTargt.id) > -1)) {
                    check = true;
                  }
                  if (drpTargt.value.tagName === 'CaseWhen') {
                    if (!(dragElement.includes('when'))) {
                      if (drpTargt.edges.length > 1) {
                        check = false;
                      }
                    }
                  }

                }
              }
            }
            if (!check) {
              if (drpTargt.value.tagName !== 'Connection') {
                if (self.workflowService.isSingleInstruction(drpTargt.value.tagName)) {
                  for (let i = 0; i < drpTargt.edges.length; i++) {
                    if (drpTargt.edges[i].target.id !== drpTargt.id) {
                      self.translate.get('workflow.message.validationError').subscribe(translatedValue => {
                        msg = translatedValue;
                      });
                      self.toasterService.error(drpTargt.value.tagName + ' ' + msg, title + '!!');
                      return;
                    }
                  }
                } else if (drpTargt.value.tagName === 'If') {

                  if (drpTargt.edges.length > 2) {
                    self.translate.get('workflow.message.ifInstructionValidationError').subscribe(translatedValue => {
                      msg = translatedValue;
                    });
                    self.toasterService.error(msg, title + '!!');
                    return;
                  }
                } else if (drpTargt.value.tagName === 'CaseWhen') {
                  if (!(dragElement.includes('when')) || drpTargt.edges.length > 1) {
                    if (drpTargt.edges.length > 1) {
                      self.translate.get('workflow.message.otherInstructionValidationError').subscribe(translatedValue => {
                        msg = translatedValue;
                      });
                      self.toasterService.error(msg, title + '!!');
                      return;
                    }
                  }
                } else if (drpTargt.value.tagName === 'When' || drpTargt.value.tagName === 'ElseWhen') {
                  if ((dragElement.includes('when')) || (dragElement.includes('elseWhen'))) {
                    if (drpTargt.edges.length > 1) {
                      self.translate.get('workflow.message.invalidTarget').subscribe(translatedValue => {
                        msg = translatedValue;
                      });
                      self.toasterService.error(msg, title + '!!');
                      return;
                    }
                  }
                } else if (self.workflowService.checkClosingCell(drpTargt.value.tagName)) {
                  if (drpTargt.edges.length > 1) {
                    for (let i = 0; i < drpTargt.edges.length; i++) {
                      if (drpTargt.edges[i].target.id !== drpTargt.id) {
                        self.translate.get('workflow.message.otherInstructionValidationError').subscribe(translatedValue => {
                          msg = translatedValue;
                        });
                        self.toasterService.error(msg, title + '!!');
                        return;
                      }
                    }
                  }
                } else if (self.workflowService.isOnlyInstruction(drpTargt.value.tagName)) {
                  let flag1 = validationCheck(drpTargt, title, msg);
                  if (!flag1) {
                    return;
                  }
                } else if (drpTargt.value.tagName === 'Try') {
                  let flag1 = false;
                  if (drpTargt.edges && drpTargt.edges.length) {
                    for (let i = 0; i < drpTargt.edges.length; i++) {
                      if (drpTargt.edges[i].source.value.tagName === 'Try' && drpTargt.edges[i].target && (drpTargt.edges[i].target.value.tagName === 'Catch' || drpTargt.edges[i].target.value.tagName === 'EndTry')) {
                        flag1 = true;
                      }
                    }
                  }
                  if (!flag1) {
                    self.translate.get('workflow.message.otherInstructionValidationError').subscribe(translatedValue => {
                      msg = translatedValue;
                    });
                    self.toasterService.error(msg, title + '!!');
                    return;
                  }
                } else if (drpTargt.value.tagName === 'Catch') {
                  let flag1 = false;
                  if (drpTargt.edges && drpTargt.edges.length) {
                    for (let i = 0; i < drpTargt.edges.length; i++) {
                      if (drpTargt.edges[i].source.value.tagName === 'Catch' && drpTargt.edges[i].target.value.tagName === 'EndTry') {
                        flag1 = true;
                      }
                    }
                  }
                  if (!flag1) {
                    self.translate.get('workflow.message.otherInstructionValidationError').subscribe(translatedValue => {
                      msg = translatedValue;
                    });
                    self.toasterService.error(msg, title + '!!');
                    return;
                  }
                } else if (drpTargt.value.tagName === 'Process') {
                  if (drpTargt.getAttribute('start') || drpTargt.getAttribute('end')) {
                    return;
                  }
                  if (drpTargt.edges && drpTargt.edges.length === 1) {
                    if (drpTargt.edges[0].value.tagName === 'Connector') {
                      return;
                    }
                  }
                } else if (drpTargt.value.tagName === 'Connector') {
                  return;
                }
                dropTarget = drpTargt;
              } else {
                if (drpTargt.value.tagName === 'Connection') {

                  if ((dragElement.match('when')) && ((drpTargt?.source?.value?.tagName != 'When' && drpTargt?.target?.value?.tagName != 'EndCase') && (drpTargt?.source?.value?.tagName != 'EndWhen' && drpTargt?.target?.value?.tagName != 'ElseWhen') && (drpTargt?.source?.value?.tagName != 'CaseWhen' && drpTargt?.target?.value?.tagName != 'When'))) {
                    return;
                  } else if ((dragElement.match('elseWhen')) && ((drpTargt?.source?.value?.tagName != 'When' && drpTargt?.target?.value?.tagName != 'EndCase') && (drpTargt?.source?.value?.tagName != 'EndWhen' && drpTargt?.target?.value?.tagName != 'ElseWhen'))) {
                    return;
                  } else if (dragElement.match('elseWhen') && (drpTargt?.source?.value?.tagName === 'EndWhen' && ((drpTargt?.target?.value?.tagName === 'ElseWhen') || drpTargt?.target?.value?.tagName === 'When'))) {
                    return;
                  } else if (!dragElement.match('paste') && !dragElement.match('when') && !dragElement.match('elseWhen') && ((drpTargt?.source?.value?.tagName === 'EndWhen' && drpTargt?.target?.value?.tagName === 'EndCase') || (drpTargt?.source?.value?.tagName === 'CaseWhen' && drpTargt?.target?.value?.tagName === 'When') || (drpTargt?.source?.value?.tagName === 'EndWhen' && drpTargt?.target?.value?.tagName === 'ElseWhen') || (drpTargt?.source?.value?.tagName === 'EndElse' && drpTargt?.target?.value?.tagName === 'EndCase') || (drpTargt?.source?.value?.tagName === 'EndWhen' && drpTargt?.target?.value?.tagName === 'When'))) {
                    return;
                  } else if ((dragElement.match('when') || dragElement.match('elseWhen')) && (drpTargt?.source?.value?.tagName === 'EndElse' && drpTargt?.target?.value?.tagName === 'EndCase')) {
                    return;
                  } else if ((dragElement.match('when') || dragElement.match('elseWhen')) && (drpTargt?.source?.value?.tagName != 'EndWhen' && drpTargt?.target?.value?.tagName != 'When')) {
                    return;
                  }
                  if (checkClosedCellWithSourceCell(drpTargt.source, drpTargt.target)) {
                    return;
                  }
                }
                parentOfEdge = drpTargt.getParent();
                flag = true;
              }
              setTimeout(() => {
                self.storeJSON();
                parentOfEdge = null;
              }, 10);
            } else {
              movedTarget = drpTargt;
            }
            if (dragElement) {
              if (dragElement.match('paste')) {
                if (self.copyId.length > 0 || (self.inventoryConf.copiedInstuctionObject && self.inventoryConf.copiedInstuctionObject.length > 0)) {
                  pasteInstruction(drpTargt);
                } else if (self.cutCell.length > 0) {
                  createClickInstruction(dragElement, drpTargt);
                }
                return;
              }
              if (drpTargt.value.tagName !== 'Connection') {
                createClickInstruction(dragElement, drpTargt);
                return;
              }
            }

          } else {
            return;
          }
          this.dropHandler(_graph, evt, drpTargt, x, y);
          if (_graph.container.style.visibility !== 'hidden') {
            _graph.container.focus();
          }
          if (flag) {
            WorkflowService.executeLayout(graph, self.preferences);
            self.drawSegmentContainers(graph);
          }
        };

        /**
         * Function: removeCells
         *
         * Removes the given cells from the graph including all connected edges if
         * includeEdges is true. The change is carried out using <cellsRemoved>.
         * This method fires <mxEvent.REMOVE_CELLS> while the transaction is in
         * progress. The removed cells are returned as an array.
         *
         * Parameters:
         *
         * cells - Array of <mxCells> to remove. If null is specified then the
         * selection cells which are deletable are used.
         * flag - Optional boolean which specifies if all connected edges
         * should be removed as well. Default is true.
         */
        mxGraph.prototype.removeCells = function (cells, flag) {
          if (cells == null) {
            cells = this.getDeletableCells(this.getSelectionCells());
          }
          if (cells?.length === 0 && typeof flag == 'boolean') {
            return cells;
          }
          if (typeof flag != 'boolean') {
            // SegmentContainer cells are internal decorators, never real instructions — skip entirely
            cells = (cells || []).filter((c: any) => c?.value?.tagName !== 'SegmentContainer');
            if (cells && cells.length) {
              deleteInstructionFromJSON(cells);
            }
          } else {
            if (cells.length === 1) {
              let _cells = [];
              cells.forEach((cell) => {
                if (cell.id && self.nodeMap.has(cell.id)) {
                  const targetCell = graph.getModel().getCell(self.nodeMap.get(cell.id));
                  if (targetCell) {
                    _cells.push(targetCell);
                  }
                  self.nodeMap.delete(cell.id)
                }
              });
              cells = cells.concat(_cells);
            }
            // in cells or descendant of cells
            cells = this.getDeletableCells(this.addAllEdges(cells));
            this.model.beginUpdate();
            try {
              this.cellsRemoved(cells);
              this.fireEvent(new mxEventObject(mxEvent.REMOVE_CELLS,
                'cells', cells, 'includeEdges', true));
            } finally {
              this.model.endUpdate();
            }
          }
          return cells;
        };

        /**
         * Function: foldCells to collapse/expand
         *
         * collapsed - Boolean indicating the collapsed state to be assigned.
         * recurse - Optional boolean indicating if the collapsed state of all
         * descendants should be set. Default is true.
         * cells - Array of <mxCells> whose collapsed state should be set. If
         * null is specified then the foldable selection cells are used.
         * checkFoldable - Optional boolean indicating of isCellFoldable should be
         * checked. Default is false.
         * evt - Optional native event that triggered the invocation.
         */
        // On this graph only: mxGraph.prototype is shared by every graph on the page
    // (editor, order view, dependency dialog), and an override there made one view
    // lay out another view's graph when a block or Segment was folded.
    graph.foldCells = function (collapse, recurse, cells, checkFoldable) {
          recurse = (recurse != null) ? recurse : true;
          this.stopEditing(false);
          // Where the folded block is on screen now: kept there after the new
          // layout (instead of re-centring the whole workflow, which jumped).
          // foldAnchor: set by foldChildBlocks so the block whose menu was used stays in place.
          const anchorCell = this.foldAnchor || (cells && cells.length > 0 ? cells[0] : null);
          this.foldAnchor = null;
          const container = this.container;
          const anchorState = anchorCell ? this.view.getState(anchorCell) : null;
          const anchorBefore = anchorState && container
            ? {x: anchorState.x - container.scrollLeft, y: anchorState.y - container.scrollTop} : null;
          this.model.beginUpdate();
          try {
            this.cellsFolded(cells, collapse, recurse, checkFoldable);
            this.fireEvent(new mxEventObject(mxEvent.FOLD_CELLS,
              'collapse', collapse, 'recurse', recurse, 'cells', cells));
            // Lay out in the same update: one render of the expanded / collapsed
            // workflow instead of two (expanding a large Segment was slow).
            WorkflowService.executeLayout(graph, self.preferences);
          } finally {
            this.model.endUpdate();
          }
          self.drawSegmentContainers(graph);
          // Keep the folded block where it was on screen (scroll by how far the
          // layout moved it). Where the workflow cannot scroll, nothing moves.
          const keepInPlace = () => {
            const st = anchorCell ? graph.view.getState(anchorCell) : null;
            if (!st || !anchorBefore || !container) {
              return;
            }
            container.scrollLeft += (st.x - container.scrollLeft) - anchorBefore.x;
            container.scrollTop += (st.y - container.scrollTop) - anchorBefore.y;
          };
          keepInPlace();
          setTimeout(keepInPlace, 0);   // again once the browser has applied the new graph size
          return cells;
        };

        /**
         * Function: addVertex
         *
         * Adds the given vertex as a child of parent at the specified
         * x and y coordinate and fires an <addVertex> event.
         */
        mxEditor.prototype.addVertex = function (parent, vertex, x, y) {
          const model = this.graph.getModel();
          while (parent != null && !this.graph.isValidDropTarget(parent)) {
            parent = model.getParent(parent);
          }
          if (!parent && !isVertexDrop) {
            return null;
          } else {
            isVertexDrop = false;
          }
          parent = (parent != null) ? parent : this.graph.getSwimlaneAt(x, y);
          const scale = this.graph.getView().scale;

          let geo = model.getGeometry(vertex);
          const pgeo = model.getGeometry(parent);

          if (this.graph.isSwimlane(vertex) &&
            !this.graph.swimlaneNesting) {
            parent = null;
          } else if (parent == null && this.swimlaneRequired) {
            return null;
          } else if (parent != null && pgeo != null) {
            // Keeps vertex inside parent
            const state = this.graph.getView().getState(parent);

            if (state != null) {
              x -= state.origin.x * scale;
              y -= state.origin.y * scale;

              if (this.graph.isConstrainedMoving) {
                const width = geo.width;
                const height = geo.height;
                let tmp = state.x + state.width;
                if (x + width > tmp) {
                  x -= x + width - tmp;
                }
                tmp = state.y + state.height;
                if (y + height > tmp) {
                  y -= y + height - tmp;
                }
              }
            } else if (pgeo != null) {
              x -= pgeo.x * scale;
              y -= pgeo.y * scale;
            }
          }

          geo = geo.clone();
          geo.x = this.graph.snap(x / scale -
            this.graph.getView().translate.x -
            this.graph.gridSize / 2);
          geo.y = this.graph.snap(y / scale -
            this.graph.getView().translate.y -
            this.graph.gridSize / 2);
          vertex.setGeometry(geo);

          if (parent == null) {
            if (parentOfEdge) {
              parent = parentOfEdge;
            } else {
              parent = this.graph.getDefaultParent();
            }
          }
          this.cycleAttribute(vertex);
          this.fireEvent(new mxEventObject(mxEvent.BEFORE_ADD_VERTEX,
            'vertex', vertex, 'parent', parent));
          model.beginUpdate();
          try {
            vertex = this.graph.addCell(vertex, parent);

            if (vertex != null) {
              this.graph.constrainChild(vertex);
              this.fireEvent(new mxEventObject(mxEvent.ADD_VERTEX, 'vertex', vertex));
            }
          } finally {
            parentOfEdge = null;
            model.endUpdate();
          }
          if (vertex != null) {
            this.graph.setSelectionCell(vertex);
            this.graph.scrollCellToVisible(vertex);
            this.fireEvent(new mxEventObject(mxEvent.AFTER_ADD_VERTEX, 'vertex', vertex));
            setTimeout(() => {
              customizedChangeEvent();
            }, 5);

          }
          return vertex;
        };

        /**
         * Event to check if connector is valid or not on drop of new instruction
         */
        graph.isValidDropTarget = function (cell, cells, evt) {
          if (cell?.value?.tagName === 'SegmentContainer') {
            // Cell moves: validate against the Segment so self.droppedCell targets it, instead of
            // keeping whatever an earlier mouse move left there.
            if (self.isCellDragging && cells && cells.length > 0) {
              const segId = cell.value.getAttribute('segmentId');
              const segCell = segId ? graph.getModel().getCell(segId) : null;
              if (segCell) { return graph.isValidDropTarget(segCell, cells, evt); }
            }
            return true;
          }
          if (cell && cell.value) {
            self.droppedCell = null;
            if (self.isCellDragging && cells && cells.length > 0) {
              if (self.movedCells.length === 0) {
                return;
              }
              const tagName = cell.value.tagName;
              if (tagName === 'Connection' || self.workflowService.isInstructionCollapsible(tagName) || tagName === 'Catch') {
                if (tagName === 'Connection') {
                  if (cell.source && cell.target) {
                    let sourceId = cell.source.id;
                    let targetId = cell.target.id;
                    let isOutside = false;
                    if (self.workflowService.checkClosingCell(cell.source.value.tagName)) {
                      sourceId = cell.source.value.getAttribute('targetId');
                      isOutside = true;
                    } else if (cell.source.value.tagName === 'Process' && cell.source.getAttribute('title') === 'start') {
                      sourceId = 'start';
                    }
                    if (self.workflowService.checkClosingCell(cell.target.value.tagName)) {
                      targetId = cell.target.value.getAttribute('targetId');
                    } else if (cell.target.value.tagName === 'Process' && cell.target.getAttribute('title') === 'start') {
                      targetId = 'start';
                    }
                    self.droppedCell = {
                      target: {source: sourceId, target: targetId, parent: cell.target.getParent()},
                      cells: self.movedCells,
                      type: cell.value.getAttribute('type'),
                      isOutside

                    };
                    return mxGraph.prototype.isValidDropTarget.apply(this, arguments);
                  }
                } else {
                  self.droppedCell = {target: cell.id, cells: self.movedCells};
                  return true;
                }
              } else {
                return false;
              }
            } else {
              isVertexDrop = true;
              if (cell.value && cell.value.tagName === 'Connection') {
                graph.clearSelection();
                if (cells && cells.length > 0) {
                  if (cell.source) {
                    if (cell.source.getParent() && cell.source.getParent().id !== '1') {
                      const _type = cell.getAttribute('type');
                      if (!(_type === 'retry' || _type === 'lock' || _type === 'options' || _type === 'segment' || _type === 'admissionTime' || _type === 'cycle' || _type === 'elseWhen' || _type === 'then' || _type === 'else' || _type === 'branch' || _type === 'try' || _type === 'catch')) {
                        cell.setParent(cell.source.getParent());
                      }
                    }
                  }
                  const parent = cell.getParent() || graph.getDefaultParent();
                  cells[0].setAttribute('parentId', parent.id)
                  if (self.workflowService.isInstructionCollapsible(cells[0].value.tagName)) {
                    let v1, v2, displayLabel = '';
                    const attr = cell.value.attributes;
                    if (attr) {
                      for (let i = 0; i < attr.length; i++) {
                        if (attr[i].value && attr[i].name) {
                          displayLabel = attr[i].value;
                          break;
                        }
                      }
                    }
                    if (cells[0].value.tagName === 'Fork') {
                      v1 = graph.insertVertex(parent, null, getCellNode('Join', 'join', null), 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, 'join');
                    } else if (cells[0].value.tagName === 'CaseWhen') {
                      v1 = graph.insertVertex(parent, null, getCellNode('EndCase', 'caseEnd', null), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'caseWhen');
                      const v2 = graph.insertVertex(cells[0], null, getCellNode('When', 'when', cells[0].id), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'when');
                      const v3 = graph.insertVertex(parent, null, getCellNode('EndWhen', 'whenEnd', null), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'when');
                      graph.insertEdge(parent, null, getConnectionNode(''), cells[0], v2);
                      graph.insertEdge(parent, null, getConnectionNode('endWhen'), v2, v3);
                      graph.insertEdge(parent, null, getConnectionNode('endCase'), v3, v1);
                    } else if (cells[0].value.tagName === 'ForkList' || cells[0].value.tagName === 'Lock' || cells[0].value.tagName === 'StickySubagent' ||
                      cells[0].value.tagName === 'Options' || cells[0].value.tagName === 'Segment' ||
                      cells[0].value.tagName === 'AdmissionTime' || cells[0].value.tagName === 'ConsumeNotices') {
                      v1 = createEndVertex(parent, cells[0].value.tagName);
                    } else if (cells[0].value.tagName === 'If') {
                      v1 = graph.insertVertex(parent, null, getCellNode('EndIf', 'ifEnd', null), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'if');
                    } else if (cells[0].value.tagName === 'When') {
                      v1 = graph.insertVertex(parent, null, getCellNode('EndWhen', 'whenEnd', null), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'when');
                    } else if (cells[0].value.tagName === 'Retry') {
                      v1 = graph.insertVertex(parent, null, getCellNode('EndRetry', 'retryEnd', null), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'retry');
                    } else if (cells[0].value.tagName === 'Cycle') {
                      v1 = graph.insertVertex(parent, null, getCellNode('EndCycle', 'cycleEnd', null), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'cycle');
                    } else if (cells[0].value.tagName === 'ElseWhen') {
                      v1 = graph.insertVertex(parent, null, getCellNode('EndElse', 'elseEnd', null), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'elseWhen');
                    } else {
                      v1 = graph.insertVertex(parent, null, getCellNode('EndTry', 'tryEnd', null), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'try');
                      v2 = graph.insertVertex(cells[0], null, getCellNode('Catch', 'catch', null), 0, 0, WorkflowService.CATCH_WIDTH, WorkflowService.CATCH_HEIGHT, 'dashRectangle');
                      graph.insertEdge(parent, null, getConnectionNode('try'), cells[0], v2);
                      graph.insertEdge(parent, null, getConnectionNode('endTry'), v2, v1);
                    }
                    graph.insertEdge(parent, null, getConnectionNode(displayLabel), cell.source, cells[0]);
                    if (cells[0].value.tagName !== 'Try' && cells[0].value.tagName !== 'CaseWhen') {
                      graph.insertEdge(parent, null, getConnectionNode(''), cells[0], v1);
                    }
                    graph.insertEdge(parent, null, getConnectionNode(''), v1, cell.target);
                    for (let x = 0; x < cell.source.edges.length; x++) {
                      if (cell.source.edges[x].id === cell.id) {
                        const _sourCellName = cell.source.value.tagName;
                        const _tarCellName = cell.target.value.tagName;
                        if (cell.target && self.workflowService.isSingleInstruction(_sourCellName) &&
                          self.workflowService.isSingleInstruction(_tarCellName)) {
                          graph.getModel().remove(cell.source.edges[x]);
                        } else {
                          cell.source.removeEdge(cell.source.edges[x], true);
                        }
                        break;
                      }
                    }

                    setTimeout(() => {
                      graph.getModel().beginUpdate();
                      try {
                        if (cells[0].id && v1.id) {
                          self.nodeMap.set(cells[0].id, v1.id);
                        }
                        const targetId = new mxCellAttributeChange(
                          v1, 'targetId',
                          cells[0].id);
                        graph.getModel().execute(targetId);
                        if (v2) {
                          const targetId2 = new mxCellAttributeChange(
                            v2, 'targetId', cells[0].id);
                          graph.getModel().execute(targetId2);
                        }
                      } finally {
                        graph.getModel().endUpdate();
                      }
                      checkConnectionLabel(cells[0], cell, false);
                    }, 0);
                    return false;
                  }
                }
                if (checkClosedCellWithSourceCell(cell.source, cell.target)) {
                  graph.removeCells(cells, true);
                  evt.preventDefault();
                  evt.stopPropagation();
                  return false;
                }
                graph.setSelectionCells(cells);
                customizedChangeEvent();
                setTimeout(() => {
                  checkConnectionLabel(cells[0], cell, true);
                  isVertexDrop = false;
                }, 0);
              } else {
                if (cell.value && cell.value.tagName === 'Connector') {
                  graph.removeCells(cells, true);
                  evt.preventDefault();
                  evt.stopPropagation();
                  return false;
                }
              }
            }
            if (this.isCellCollapsed(cell)) {
              return true;
            }
            return mxGraph.prototype.isValidDropTarget.apply(this, arguments);
          }
        };

        initGraph();
        self.centered();

        WorkflowService.executeLayout(graph, self.preferences);
        self.drawSegmentContainers(graph);

        const mgr = new mxAutoSaveManager(graph);
        mgr.save = function () {
          if (!self.isLoading && !self.isTrash) {
            setTimeout(() => {
              if (!self.implicitSave) {
                if (self.workflow.actual) {
                  self.implicitSave = true;
                  if (self.noSave) {
                    self.noSave = false;
                  } else {
                    if (!self.skipXMLToJSONConversion) {
                      self.xmlToJsonParser();
                    } else {
                      self.skipXMLToJSONConversion = false;
                    }
                    if (self.workflow.configuration && self.workflow.configuration.instructions && self.workflow.configuration.instructions.length > 0) {
                      graph.setEnabled(true);
                    } else {
                      const _hasReal1 = graph.getChildCells(graph.getDefaultParent())
                        .some((c: any) => c.vertex && c.value?.tagName
                          && !['Process', 'Connector', 'Connection', 'SegmentContainer'].includes(c.value.tagName));
                      if (_hasReal1) {
                        console.warn('[SEGMENT DEBUG] Skipping reloadDummyXml -- graph has real content despite empty configuration.');
                        graph.setEnabled(true);
                      } else {
                        self.reloadDummyXml(graph);
                      }
                    }
                    self.validateJSON();
                  }
                  setTimeout(() => {
                    self.implicitSave = false;
                  }, 250);
                }
              }
            }, 200);
          } else {
            if (self.workflow.configuration && self.workflow.configuration.instructions && self.workflow.configuration.instructions.length > 0) {
              graph.setEnabled(true);
            } else {
              const _hasReal2 = graph.getChildCells(graph.getDefaultParent())
                .some((c: any) => c.vertex && c.value?.tagName
                  && !['Process', 'Connector', 'Connection', 'SegmentContainer'].includes(c.value.tagName));
              if (_hasReal2) {
                console.warn('[SEGMENT DEBUG] Skipping reloadDummyXml -- graph has real content despite empty configuration.');
                graph.setEnabled(true);
              } else {
                self.reloadDummyXml(graph);
              }
            }
          }
        };
      } else {
        this.updateXMLJSON(false);
      }
    }

    /*
     * Function:
     */
    function checkNestedForkList(cell): boolean {
      let flag = true;
      if (cell.value && cell.value.tagName) {
        const tagName = cell.value.tagName;
        if (tagName === 'ForkList') {
          flag = false;
        } else if (self.workflowService.isInstructionCollapsible(tagName) || tagName === 'Connection') {
          let obj = {
            flag: true
          };
          checkParentRecursively(cell.getParent(), obj);
          flag = obj.flag;
        }
      } else {
        if (cell.target) {
          let id = cell.target;
          if (cell.target.source) {
            id = cell.target.source;
          }
          let obj = {
            flag: true
          };

          let dropCell = graph.getModel().getCell(id);
          if (dropCell && dropCell.value && (dropCell.value.tagName == 'ForkList' || dropCell.value.tagName == 'StickySubagent')) {
            for (let x in cell.cells) {
              if (cell.cells[x].value && cell.cells[x].value.tagName === 'Fork') {
                flag = false;
                break;
              }
            }
          }
          if (flag) {
            checkParentRecursively(dropCell, obj);
            if (!obj.flag) {
              for (let x in cell.cells) {
                if (cell.cells[x].value) {
                  if (cell.cells[x].value.tagName === 'ForkList') {
                    if (cell.isOutside) {
                      flag = true;
                    } else {
                      flag = false;
                    }
                    break;
                  } else if (self.workflowService.isInstructionCollapsible(cell.cells[x].value.tagName)) {
                    if (flag) {
                      checkChildRecursively(cell.cells[x]);
                    } else {
                      break;
                    }
                  }
                }
              }
            }
          }
        }
      }

      function checkParentRecursively(parentCell, obj): void {
        if (parentCell) {
          if (parentCell.value) {
            if (parentCell.value.tagName === 'ForkList') {
              obj.flag = false;
            } else {
              checkParentRecursively(parentCell.getParent(), obj);
            }
          }
        }
      }

      function checkChildRecursively(cell): void {
        for (let y in cell.children) {
          if (cell.children[y].value) {
            if (cell.children[y].value.tagName === 'ForkList') {
              flag = false;
              break;
            } else if (self.workflowService.isInstructionCollapsible(cell.children[y].value.tagName)) {
              checkChildRecursively(cell.children[y]);
            }
          }
        }
      }

      if (!flag) {
        let title = '';
        let msg = '';
        self.translate.get('workflow.message.invalidTarget').subscribe(translatedValue => {
          title = translatedValue;
        });
        self.translate.get('workflow.message.nestedForkListInstruction').subscribe(translatedValue => {
          msg = translatedValue;
        });
        self.toasterService.error(msg, title + '!!');
      }

      return flag;
    }

    /**
     * Function: check the shape of selected cell
     */
    function checkState() {
      if (dropTargetForPaste && graph.currentHighlight) {
        graph.currentHighlight.destroy();
      }
    }

    /**
     * Function: Remove selected cells from JSON
     */
    function deleteInstructionFromJSON(cells): void {
      cells = cells.filter((cell) => cell != null && cell.id != null);
      cells.forEach((cell, index) => {
        deleteRecursively(self.workflow.configuration, cell, '', (index === cells.length - 1) ? () => {
          setTimeout(() => {
            if (!self.workflow.configuration.instructions) {
              self.workflow.configuration.instructions = [];
            }
            if (self.editor && self.editor.graph) {
              self.updateXMLJSON(true);
              self.updateJobs(graph, false);
            }
          }, 1);
        } : null);
      });
    }

    function mergeInternalInstructions(instructions, index): void {
      let instructionsArr = [];
      if (instructions[index].TYPE === 'Fork') {
        for (const i in instructions[index].branches) {
          instructionsArr = instructionsArr.concat(instructions[index].branches[i].instructions)
        }
      } else if (instructions[index].TYPE === 'If') {
        if (instructions[index].then && instructions[index].then.instructions) {
          instructionsArr = instructionsArr.concat(instructions[index].then.instructions)
        }
        if (instructions[index].else && instructions[index].else.instructions) {
          instructionsArr = instructionsArr.concat(instructions[index].else.instructions)
        }
      } else if (instructions[index].TYPE === 'Try') {
        instructionsArr = instructionsArr.concat(instructions[index].instructions);
        if (instructions[index].catch && instructions[index].catch.instructions) {
          instructionsArr = instructionsArr.concat(instructions[index].catch.instructions)
        }
      } else if (instructions[index].TYPE === 'CaseWhen') {
        if (instructions[index].instructions && Array.isArray(instructions[index].instructions)) {
          instructions[index].instructions.forEach((instr, instrIndex) => {
            if (instr.TYPE === 'When' && instr.instructions) {
              instructionsArr = instructionsArr.concat(instr.instructions);
            } else if (instr.TYPE === 'ElseWhen' && instr.instructions) {
              instructionsArr = instructionsArr.concat(instr.instructions);
            }
          });
        }
      } else {
        instructionsArr = instructionsArr.concat(instructions[index].instructions)
      }
      for (let i = 0; i < instructionsArr.length; i++) {
        instructions.splice(index + i + 1, 0, instructionsArr[i]);
      }
    }

    function deleteRecursively(_json, _cell, _type, cb) {
      if (!_cell || _cell.id == null) {
        if (cb) { cb(); }
        return;
      }
      if (self.selectedNode && self.selectedNode.cell.id === _cell.id) {
        self.selectedNode = null;
      }

      function iterateJson(json, cell, type) {
        if (json && json.instructions) {
          json.instructions = json.instructions.filter((item) => item != null);
          for (let x = 0; x < json.instructions.length; x++) {
            if (json.instructions[x].id == cell.id) {
              if (self.node && self.node.isCloseable && !self.node.deleteAll) {
                mergeInternalInstructions(json.instructions, x);
              }
              if (self.copyId && self.copyId.length > 0 && self.copyId.indexOf(json.instructions[x].uuid) > -1) {
                self.copyId.splice(self.copyId.indexOf(json.instructions[x].uuid), 1);
              }
              json.instructions.splice(x, 1);
              if (json.instructions.length === 0 && type !== 'catch') {
                delete json.instructions;
                delete json.id;
              }
              break;
            }

            if (json.instructions[x].instructions) {
              iterateJson(json.instructions[x], cell, '');
            }
            if (json.instructions[x].catch) {
              if (json.instructions[x].catch.id == cell.id) {
                delete json.instructions[x].catch;
                break;
              }
              if (json.instructions[x].catch.instructions && json.instructions[x].catch.instructions.length > 0) {
                iterateJson(json.instructions[x].catch, cell, 'catch');
              }
            }
            if (json.instructions[x].then) {
              iterateJson(json.instructions[x].then, cell, '');
            }
            if (json.instructions[x].else) {
              iterateJson(json.instructions[x].else, cell, '');
            }
            if (json.instructions[x].branches) {
              for (let i = 0; i < json.instructions[x].branches.length; i++) {
                iterateJson(json.instructions[x].branches[i], cell, '');
                if (!json.instructions[x].branches[i].instructions) {
                  json.instructions[x].branches.splice(i, 1);
                }
              }
            }
          }
        }
      }

      iterateJson(_json, _cell, _type);
      if (cb) {
        cb();
      }
    }

    /**
     * Function: Get first and last cell from the user selected cells
     */
    function isCellSelectedValid(cells): any {
      const obj = {firstCell: null, lastCell: null, ids: [], invalid: false};
      if (cells.length === 2) {
        if (!checkClosedCellWithSourceCell(cells[0], cells[1])) {
          const x = graph.getEdgesBetween(cells[0], cells[1]);
          if (x.length === 0) {
            obj.invalid = true;
            return obj;
          }
        }
      }
      for (let i = 0; i < cells.length; i++) {
        obj.invalid = !isSelectedCellConnected(cells, cells[i]);
        obj.ids.push(cells[i].id);
        if (!isParentAlsoSelected(cells, cells[i])) {
          if (!obj.firstCell) {
            obj.firstCell = cells[i];
          }
          if (!obj.lastCell) {
            obj.lastCell = cells[i];
          }
          if (obj.firstCell && obj.firstCell.geometry.y > cells[i].geometry.y) {
            obj.firstCell = cells[i];
          }
        }
        if (!obj.lastCell || (obj.lastCell.geometry.y < cells[i].geometry.y)) {
          obj.lastCell = cells[i];
        }
      }
      return obj;
    }

    /**
     * Function : To check is parent instruction also selected or not
     */
    function isParentAlsoSelected(cells, cell): boolean {
      let flag = false;
      for (let i = 0; i < cells.length; i++) {
        if (cells[i].id === cell.getParent().id) {
          flag = true;
          break;
        }
      }

      return flag;
    }

    /**
     * Function: To check is selected instructions are interconnected or not
     */
    function isSelectedCellConnected(cells, cell): boolean {
      let flag = false;
      for (let i = 0; i < cells.length; i++) {
        if (graph.getEdgesBetween(cells[i], cell).length > 0) {
          flag = true;
          break;
        } else {
          if (self.workflowService.checkClosingCell(cell.value.tagName)) {
            flag = true;
            break;
          }
        }
      }
      return flag;
    }

    /**
     * Function: To check source is closed with its own closing cell or not
     */
    function checkClosedCellWithSourceCell(sour, targ): boolean {
      const sourName = sour.value.tagName;
      const tarName = targ.value.tagName;
      return (sourName === 'Fork' && tarName === 'Join') || (sourName === 'CaseWhen' && tarName === 'EndCase') ||
        (sourName === 'If' && tarName === 'EndIf') || (sourName === 'When' && tarName === 'EndWhen') ||
        (sourName === 'ConsumeNotices' && tarName === 'EndConsumeNotices') ||
        (sourName === 'Try' && tarName === 'EndTry') ||
        (sourName === 'Try' && tarName === 'Catch') ||
        (sourName === 'Catch' && tarName === 'EndTry') ||
        (sourName === 'Retry' && tarName === 'EndRetry') ||
        (sourName === 'Cycle' && tarName === 'EndCycle') || (sourName === 'ElseWhen' && tarName === 'EndElse') ||
        (sourName === 'ForkList' && tarName === 'EndForkList') ||
        (sourName === 'Lock' && tarName === 'EndLock') ||
        (sourName === 'Options' && tarName === 'EndOptions') ||
        (sourName === 'AdmissionTime' && tarName === 'EndAdmissionTime') ||
        (sourName === 'StickySubagent' && tarName === 'EndStickySubagent') ||
        (sourName === 'Segment' && tarName === 'EndSegment');
    }

    function getLastNodeAndConnect(name, parent, parentCell, cell, cells): any {
      let label1;
      let label2;
      let v2;
      let _sour;
      let _tar;
      let _middle;
      if (name === 'If') {
        label1 = 'then';
        label2 = 'endIf';
        v2 = graph.insertVertex(parent, null, getCellNode('EndIf', 'ifEnd', parentCell.id), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'if');
      } else if (name === 'Fork') {
        label1 = 'branch';
        label2 = 'join';
        v2 = graph.insertVertex(parent, null, getCellNode('Join', 'join', parentCell.id), 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, 'join');
      } else if (name === 'Retry') {
        label1 = 'retry';
        label2 = 'endRetry';
        v2 = graph.insertVertex(parent, null, getCellNode('EndRetry', 'retryEnd', parentCell.id), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'retry');
      } else if (name === 'CaseWhen') {
        label1 = 'caseWhen';
        label2 = 'endCase';
        v2 = graph.insertVertex(parent, null, getCellNode('EndCase', 'caseEnd', parentCell.id), 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, 'caseWhen');
      } else if (name === 'When') {
        label1 = 'when';
        label2 = 'endWhen';
        v2 = graph.insertVertex(parent, null, getCellNode('EndWhen', 'whenEnd', parentCell.id), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'when');
      } else if (name === 'ElseWhen') {
        label1 = 'elseWhen';
        label2 = 'endElse';
        v2 = graph.insertVertex(parent, null, getCellNode('EndElse', 'elseEnd', parentCell.id), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'elseWhen');
      } else if (name === 'Lock') {
        label1 = 'lock';
        label2 = 'endLock';
        v2 = graph.insertVertex(parent, null, getCellNode('EndLock', 'lockEnd', parentCell.id), 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, 'lock');
      } else if (name === 'StickySubagent') {
        label1 = 'stickySubagent';
        label2 = 'endStickySubagent';
        v2 = graph.insertVertex(parent, null, getCellNode('EndStickySubagent', 'stickySubagentEnd', parentCell.id), 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, 'stickySubagent');
      } else if (name === 'Options') {
        label1 = 'options';
        label2 = 'endOptions';
        v2 = graph.insertVertex(parent, null, getCellNode('EndOptions', 'optionsEnd', parentCell.id), 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, 'options');
      } else if (name === 'AdmissionTime') {
        label1 = 'admissionTime';
        label2 = 'endAdmissionTime';
        v2 = graph.insertVertex(parent, null, getCellNode('EndAdmissionTime', 'admissionTimeEnd', parentCell.id), 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, 'admissionTime');
      } else if (name === 'ConsumeNotices') {
        label1 = 'consumeNotices';
        label2 = 'endConsumeNotices';
        v2 = graph.insertVertex(parent, null, getCellNode('EndConsumeNotices', 'lockConsumeNotices', parentCell.id), 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, 'consumeNotices');
      } else if (name === 'Cycle') {
        label1 = 'cycle';
        label2 = 'endCycle';
        v2 = graph.insertVertex(parent, null, getCellNode('EndCycle', 'cycleEnd', parentCell.id), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'cycle');
      } else if (name === 'ForkList') {
        label1 = 'forkList';
        label2 = 'endForkList';
        v2 = graph.insertVertex(parent, null, getCellNode('EndForkList', 'forkListEnd', parentCell.id), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'forkList');
      } else if (name === 'Segment') {
        label1 = 'segment';
        label2 = 'endSegment';
        v2 = graph.insertVertex(parent, null, getCellNode('EndSegment', 'segmentEnd', parentCell.id), 0, 0, 2, 2, 'closeSegment');
      }

      if (cell) {
        if (cell.edges) {
          for (let i = 0; i < cell.edges.length; i++) {
            if (cell.edges[i].target && cell.edges[i].target.id === cell.id) {
              _sour = cell.edges[i];
            }
            if (cell.edges[i].source && cell.edges[i].source.id === cell.id) {
              _tar = cell.edges[i];
            }
          }
          if (self.workflowService.isInstructionCollapsible(cell.value.tagName)) {
            _tar = getEndNode(cell);
            _middle = _tar.source;
          } else {
            _middle = cell;
          }

        }
      } else {
        cell = cells.firstCell;
        for (let i = 0; i < cell.edges.length; i++) {
          if (cell.edges[i].target.id === cell.id) {
            _sour = cell.edges[i];
            break;
          }
        }
        const lastCellName = cells.lastCell.value.tagName;
        if (self.workflowService.isInstructionCollapsible(lastCellName)) {
          _tar = getEndNode(cells.lastCell);
          _middle = _tar.source;
        } else {
          for (let i = 0; i < cells.lastCell.edges.length; i++) {
            if (cells.lastCell.edges[i].source && cells.lastCell.edges[i].source.id === cells.lastCell.id) {
              _tar = cells.lastCell.edges[i];

              break;
            }
          }
          _middle = cells.lastCell;
        }
      }
      connectExtraNodes(parentCell, v2, parent, _sour, _tar);
      graph.insertEdge(parent, null, getConnectionNode(label1), parentCell, cell);
      graph.insertEdge(parent, null, getConnectionNode(label2), _middle, v2);
      return {
        _sour, _tar
      };
    }

    /**
     * Function: Move selected cell into dropped cell
     */
    function moveSelectedCellToDroppedCell(cell, parentCell, cells): void {
      const cellName = parentCell.value.tagName;
      let parent;
      if (cell) {
        parent = cell.getParent();
      } else {
        parent = cells.firstCell.getParent();
      }
      let _sour, _tar;
      if (cellName === 'Try') {
        let v2, v3, _middle;
        v2 = graph.insertVertex(parent, null, getCellNode('EndTry', 'tryEnd', parentCell.id), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'try');
        v3 = graph.insertVertex(parent, null, getCellNode('Catch', 'catch', parentCell.id), 0, 0, WorkflowService.CATCH_WIDTH, WorkflowService.CATCH_HEIGHT, 'dashRectangle');
        if (cell) {
          if (cell.edges) {
            for (let i = 0; i < cell.edges.length; i++) {
              if (cell.edges[i].target && cell.edges[i].target.id === cell.id) {
                _sour = cell.edges[i];
              }
              if (cell.edges[i].source && cell.edges[i].source.id === cell.id) {
                _tar = cell.edges[i];
              }
            }
            if (self.workflowService.isInstructionCollapsible(cell.value.tagName)) {
              _tar = getEndNode(cell);
              _middle = _tar.source;
            } else {
              _middle = cell;
            }

          }
        } else {
          cell = cells.firstCell;
          for (let i = 0; i < cell.edges.length; i++) {
            if (cell.edges[i].target.id === cell.id) {
              _sour = cell.edges[i];
              break;
            }
          }
          const lastCellName = cells.lastCell.value.tagName;
          if (self.workflowService.isInstructionCollapsible(lastCellName)) {
            _tar = getEndNode(cells.lastCell);
            _middle = _tar.source;
          } else {
            for (let i = 0; i < cells.lastCell.edges.length; i++) {
              if (cells.lastCell.edges[i].source && cells.lastCell.edges[i].source.id === cells.lastCell.id) {
                _tar = cells.lastCell.edges[i];

                break;
              }
            }
            _middle = cells.lastCell;
          }
        }
        connectExtraNodes(parentCell, v2, parent, _sour, _tar);
        graph.insertEdge(parent, null, getConnectionNode('try'), parentCell, cell);
        graph.insertEdge(parent, null, getConnectionNode('try'), _middle, v3);
        graph.insertEdge(parent, null, getConnectionNode('endTry'), v3, v2);
      } else if (self.workflowService.isInstructionCollapsible(cellName) && cellName !== 'Try') {
        const obj = getLastNodeAndConnect(cellName, parent, parentCell, cell, cells);
        _sour = obj._sour;
        _tar = obj._tar;
      }
      if (_sour && _tar) {
        graph.getModel().remove(_sour);
        graph.getModel().remove(_tar);
      }
      if (!self.implicitSave) {
        self.xmlToJsonParser();
      }
      self.updateXMLJSON(true);
    }

    /**
     * Function to connect new node with existing connections
     */
    function connectExtraNodes(v1, v2, parent, _sour, _tar): void {
      let l1 = '', l2 = '';
      if (_sour && _sour.value) {
        const attrs = clone(_sour.value.attributes);
        if (attrs) {
          for (let i = 0; i < attrs.length; i++) {
            if (attrs[i].nodeName === 'type') {
              l1 = attrs[i].nodeValue;
            }
          }
        }
      }

      if (_tar && _tar.value) {
        const attrs2 = clone(_tar.value.attributes);
        if (attrs2) {
          for (let i = 0; i < attrs2.length; i++) {
            if (attrs2[i].nodeName === 'type') {
              l2 = attrs2[i].nodeValue;
            }
          }
        }
      }
      if (_sour && _tar) {
        graph.insertEdge(parent, null, getConnectionNode(l1), _sour.source, v1);
        graph.insertEdge(parent, null, getConnectionNode(l2), v2, _tar.target);
      }
    }

    /**
     * Get end node of If/Fork/Try/Retry/Lock/Options/StickySubagent/Cycle/ForkList/ConsumeNotices
     */
    function getEndNode(cell): any {
      let targetNode = {};

      function recursive(target): void {
        const edges = target.edges;
        if (checkClosedCellWithSourceCell(cell, target)) {

          const attrs = target.value.attributes;
          if (attrs) {
            for (let i = 0; i < attrs.length; i++) {
              if (attrs[i].nodeName === 'targetId' && attrs[i].nodeValue === cell.id) {
                for (let x = 0; x < edges.length; x++) {
                  if (edges[x].target && edges[x].target.id !== target.id) {
                    targetNode = edges[x];
                    break;
                  }
                }
                break;
              }
            }
          }
        }
        if (edges && edges.length > 0) {
          for (let j = 0; j < edges.length; j++) {
            if (edges[j].target) {
              if (edges[j].target.id !== target.id) {
                if (checkClosedCellWithSourceCell(cell, edges[j].target)) {
                  const attrs = edges[j].target.value.attributes;
                  if (attrs) {
                    for (let i = 0; i < attrs.length; i++) {
                      if (attrs[i].nodeName === 'targetId' && (attrs[i].nodeValue === cell.id || attrs[i].nodeValue === target.id)) {
                        const _edges = edges[j].target.edges;
                        for (let x = 0; x < _edges.length; x++) {
                          if (_edges[x].target.id !== edges[j].target.id) {
                            targetNode = _edges[x];
                            break;
                          }
                        }
                        break;
                      }
                    }
                  }
                } else {
                  if (edges[j].target) {
                    if (_iterateId !== edges[j].target.id) {
                      _iterateId = edges[j].target.id;
                      recursive(edges[j].target);
                    }
                  }
                }
              }
            }
          }
          if (!targetNode) {
            for (let i = 0; i < edges.length; i++) {
              if (edges[i] && edges[i].target) {
                if (_iterateId !== edges[i].target.id) {
                  _iterateId = edges[i].target.id;
                  recursive((edges[i].target));
                }
                break;
              }
            }
          }
        }
      }

      recursive(cell);
      return targetNode;
    }

    function initGraph(): void {
      const model = graph.getModel();
      if (model.root) {
        if (model.root.children) {
          for (const i in model.root.children) {
            if (model.root.children[i].children) {
              for (const j in model.root.children[i].children) {
                if (model.root.children[i].children[j].value && model.root.children[i].children[j].value.tagName) {
                  const tagName = model.root.children[i].children[j].value.tagName;
                  if (!tagName.match(/Connector/) && !tagName.match(/Connection/) && !tagName.match(/Process/)) {
                    graph.setEnabled(true);
                    break;
                  }
                }
              }
            }
          }
        }
      }
    }

    /**
     * Create new connection object
     */
    function getConnectionNode(displayLabel: string): any {
      // Create new Connection object
      const connNode = doc.createElement('Connection');
      let str = displayLabel, type = displayLabel;
      if (displayLabel.substring(0, 6) === '$TYPE$') {
        type = 'branch';
        str = displayLabel.substring(6);
      }
      connNode.setAttribute('displayLabel', str);
      connNode.setAttribute('type', type);
      return connNode;
    }

    /**
     * Create new Node object
     */
    function getCellNode(name: string, displayLabel: string, id: any): any {
      // Create new node object
      const _node = doc.createElement(name);
      _node.setAttribute('displayLabel', displayLabel);
      if (id) {
        _node.setAttribute('targetId', id);
      }
      if (displayLabel === 'when') {
        _node.setAttribute('predicate', '$returnCode > 0');
      }
      return _node;
    }

    /**
     * change displayLabel of EndIf and Join
     */
    function changeLabelOfConnection(cell, data): void {
      graph.getModel().beginUpdate();
      try {
        const type = new mxCellAttributeChange(
          cell, 'type',
          data);
        graph.getModel().execute(type);
      } finally {
        graph.getModel().endUpdate();
        self.skipXMLToJSONConversion = false;
      }
    }

    function checkConnectionLabel(cell, _dropTarget, isChange): void {
      graph.getModel().beginUpdate();
      try {
        const uuid = new mxCellAttributeChange(
          cell, 'uuid', self.coreService.create_UUID()
        );
        graph.getModel().execute(uuid);
      } finally {
        graph.getModel().endUpdate();
      }
      if (!isChange) {
        const _type = _dropTarget.getAttribute('type');
        if (_type && (_type === 'join' || _type === 'endCase' || _type === 'branch' || _type === 'endIf' || _type === 'endWhen' || _type === 'endRetry'
          || _type === 'endCycle' || _type === 'endElse' || _type === 'endTry' || _type === 'endLock' || _type === 'endConsumeNotices')) {
          let _label1, _label2;
          if (_type === 'join') {
            _label1 = 'join';
            _label2 = 'branch';
          }
          if (_type === 'endCase') {
            _label1 = 'endCase';
          } else if (_type === 'branch') {
            _label1 = 'branch';
          } else if (_type === 'endIf') {
            _label1 = 'endIf';
          } else if (_type === 'endWhen') {
            _label1 = 'endWhen';
          } else if (_type === 'endRetry') {
            _label1 = 'endRetry';
          } else if (_type === 'endCycle') {
            _label1 = 'endCycle';
          } else if (_type === 'endElse') {
            _label1 = 'endElse';
          } else if (_type === 'endLock') {
            _label1 = 'endLock';
          } else if (_type === 'endConsumeNotices') {
            _label1 = 'endConsumeNotices';
          } else if (_type === 'try') {
            _label1 = 'try';
          } else if (_type === 'endTry') {
            _label1 = 'endTry';
          }
          for (let i = 0; i < cell.edges.length; i++) {
            if (cell.edges[i].target !== cell.id) {
              if (self.workflowService.checkClosingCell(cell.edges[i].target.value.tagName)) {
                if (cell.edges[i].target.edges) {
                  for (let j = 0; j < cell.edges[i].target.edges.length; j++) {
                    if (cell.edges[i].target.edges[j].target && cell.edges[i].target.edges[j].target.id !== cell.edges[i].target.id) {
                      changeLabelOfConnection(cell.edges[i].target.edges[j], _label1);
                      break;
                    }
                  }
                }
              } else if (self.workflowService.isInstructionCollapsible(cell.edges[i].target.value.tagName)) {
                changeLabelOfConnection(cell.edges[i], _label2 || _label1);
              } else if (cell.edges[i].target.value.tagName === 'Catch') {
                changeLabelOfConnection(cell.edges[i], 'try');
              }
            }
          }
        }
      } else {
        if (cell?.edges) {
          let _tempCell: any;
          for (let i = 0; i < cell.edges.length; i++) {
            if (_tempCell) {
              if (cell.edges[i].target !== cell.id) {
                if (cell.edges[i].target.value.tagName === 'Join') {
                  changeLabelOfConnection(_tempCell, 'branch');
                  changeLabelOfConnection(cell.edges[i], 'join');
                }
                if (cell.edges[i].target.value.tagName === 'EndCase') {
                  changeLabelOfConnection(cell.edges[i], 'endCase');
                } else if (cell.edges[i].target.value.tagName === 'EndIf') {
                  changeLabelOfConnection(cell.edges[i], 'endIf');
                } else if (cell.edges[i].target.value.tagName === 'EndWhen') {
                  changeLabelOfConnection(cell.edges[i], 'endWhen');
                } else if (cell.edges[i].target.value.tagName === 'EndRetry') {
                  changeLabelOfConnection(cell.edges[i], 'endRetry');
                } else if (cell.edges[i].target.value.tagName === 'EndCycle') {
                  changeLabelOfConnection(cell.edges[i], 'endCycle');
                } else if (cell.edges[i].target.value.tagName === 'EndElse') {
                  changeLabelOfConnection(cell.edges[i], 'endElse');
                } else if (cell.edges[i].target.value.tagName === 'EndLock') {
                  changeLabelOfConnection(cell.edges[i], 'endLock');
                } else if (cell.edges[i].target.value.tagName === 'EndStickySubagent') {
                  changeLabelOfConnection(cell.edges[i], 'endStickySubagent');
                } else if (cell.edges[i].target.value.tagName === 'EndConsumeNotices') {
                  changeLabelOfConnection(cell.edges[i], 'endConsumeNotices');
                } else if (cell.edges[i].target.value.tagName === 'EndTry') {
                  changeLabelOfConnection(cell.edges[i], 'endTry');
                }
              }
            }
            if (cell.edges[i].source !== cell.id) {
              if (self.workflowService.checkClosingCell(cell.edges[i].source.value.tagName)) {
                _tempCell = cell.edges[i];
              }
            }

            if (_dropTarget.getAttribute('type')) {
              const typeAttr = _dropTarget.getAttribute('type');
              if (((typeAttr === 'join') && cell.edges[i].id !== _dropTarget.id)) {
                changeLabelOfConnection(cell.edges[i], 'branch');
              } else if (((typeAttr === 'endIf') && cell.edges[i].id !== _dropTarget.id)) {
                changeLabelOfConnection(cell.edges[i], '');
              } else if (((typeAttr === 'endCaseWhen') && cell.edges[i].id !== _dropTarget.id) || ((typeAttr === 'endElse') && cell.edges[i].id !== _dropTarget.id) || ((typeAttr === 'endWhen') && cell.edges[i].id !== _dropTarget.id)) {
                changeLabelOfConnection(cell.edges[i], '');
              } else if (((typeAttr === 'endConsumeNotices' || typeAttr === 'endCycle' || typeAttr === 'endElse' || typeAttr === 'endLock' || typeAttr === 'endTry' || typeAttr === 'endTry') && cell.edges[i].id !== _dropTarget.id)) {
                changeLabelOfConnection(cell.edges[i], '');
              }
            }
            if (cell.id !== cell.edges[i].target.id) {
              const attrs = cell.edges[i].value.attributes;
              if (attrs) {
                if (attrs[0].value && (attrs[0].value === 'then' || attrs[0].value === 'else')) {
                  graph.getModel().beginUpdate();
                  try {
                    const type = new mxCellAttributeChange(
                      cell.edges[i], 'type',
                      '');
                    graph.getModel().execute(type);
                  } finally {
                    graph.getModel().endUpdate();
                  }
                }
              }
            } else if (cell.id !== cell.edges[i].source.id) {
              const attrs = cell.edges[i].value.attributes;
              if (attrs && attrs.length > 0) {
                if (attrs[0].value === 'If') {
                  if (cell.edges[i].target.value.tagName !== 'If' && cell.edges[i].source.value.tagName !== 'If' && cell.value.tagName !== 'If') {
                    graph.getModel().beginUpdate();
                    try {
                      const type = new mxCellAttributeChange(
                        cell.edges[i], 'type',
                        '');
                      graph.getModel().execute(type);
                    } finally {
                      graph.getModel().endUpdate();
                    }
                  }
                }
              }
            }
          }
        }
      }
    }

    function updateProperties(obj): void {

      if (self.selectedNode && self.selectedNode.cell) {

        graph.getModel().beginUpdate();
        let flag = true;
        try {
          if (self.selectedNode.type === 'Job') {
            flag = self.updateJobProperties(self.selectedNode);
            const edit = new mxCellAttributeChange(
              obj.cell, 'jobName', self.selectedNode.newObj.jobName || 'job');
            graph.getModel().execute(edit);
            const edit2 = new mxCellAttributeChange(
              obj.cell, 'defaultArguments', JSON.stringify(self.selectedNode.newObj.defaultArguments));
            graph.getModel().execute(edit2);
          } else if (self.selectedNode.type === 'AddOrder') {
            if (self.selectedNode.newObj.workflow) {
              const argu: any = {};
              if ((self.selectedNode.newObj.arguments && self.selectedNode.newObj.arguments.length > 0) ||
                (self.selectedNode.newObj.forkListArguments && self.selectedNode.newObj.forkListArguments.length > 0)) {
                if ((self.selectedNode.newObj.arguments && self.selectedNode.newObj.arguments.length > 0)) {
                  argu.arguments = self.coreService.clone(self.selectedNode.newObj.arguments);
                  argu.arguments.forEach((item) => {
                    item.value = self.coreService.toStoredValue(item.value, 'E');
                  });
                  self.coreService.convertArrayToObject(argu, 'arguments', false);
                } else {
                  argu.arguments = {};
                }
                if (self.selectedNode.newObj.forkListArguments) {
                  self.selectedNode.newObj.forkListArguments.forEach((item) => {
                    argu.arguments[item.name] = [];
                    if (item.actualList) {
                      for (const i in item.actualList) {
                        const listObj = {};
                        item.actualList[i].forEach((data) => {
                          if (data.value !== undefined) {
                            data.value = self.coreService.toStoredValue(data.value, 'E');
                            listObj[data.name] = data.value;
                          }
                        });
                        if (!isEmpty(listObj)) {
                          argu.arguments[item.name].push(listObj);
                        }
                      }
                    }
                  });
                }
              } else {
                argu.arguments = {};
              }
              if (self.selectedNode.newObj.mapArguments) {
                self.selectedNode.newObj.mapArguments.forEach((item) => {
                  argu.arguments[item.name] = [];

                  if (item.actualMap) {
                    for (const i in item.actualMap) {
                      const mapObj = {};
                      item.actualMap[i].forEach((data) => {

                        if (data.value !== undefined) {
                          data.value = self.coreService.toStoredValue(data.value, 'E');
                          mapObj[data.name] = data.value;
                        }

                      });
                      if (!isEmpty(mapObj)) {
                        // argu.arguments[item.name].push({mapObj});
                        argu.arguments[item.name] = {...mapObj};
                      }
                    }
                  }
                });
              } else {
                argu.arguments = {};
              }

              const edit = new mxCellAttributeChange(
                obj.cell, 'arguments', JSON.stringify(argu.arguments));
              graph.getModel().execute(edit);
            }
            const edit3 = new mxCellAttributeChange(
              obj.cell, 'workflowName', self.selectedNode.newObj.workflowName);
            graph.getModel().execute(edit3);
            const edit4 = new mxCellAttributeChange(
              obj.cell, 'remainWhenTerminated', self.selectedNode.newObj.remainWhenTerminated);
            graph.getModel().execute(edit4);
            let startPosition;
            if (self.selectedNode.newObj.startPosition) {
              if (self.newPositions && self.newPositions.has(self.selectedNode.newObj.startPosition)) {
                startPosition = JSON.stringify(self.newPositions.get(self.selectedNode.newObj.startPosition));
              } else if (self.positions && self.positions.has(self.selectedNode.newObj.startPosition)) {
                startPosition = JSON.stringify(self.positions.get(self.selectedNode.newObj.startPosition));
              }
            }

            const edit5 = new mxCellAttributeChange(
              obj.cell, 'startPosition', startPosition)
            graph.getModel().execute(edit5);

            let endPositions;
            if (self.selectedNode.newObj.endPositions) {
              let arr = [];
              self.selectedNode.newObj.endPositions.forEach((item) => {
                if (self.newPositions) {
                  if (self.newPositions.has(item)) {
                    arr.push(self.newPositions.get(item));
                  }
                } else {
                  if (self.positions && self.positions.has(item)) {
                    arr.push(self.positions.get(item));
                  }
                }
              });
              endPositions = JSON.stringify(arr);
            }

            const edit6 = new mxCellAttributeChange(
              obj.cell, 'endPositions', endPositions);
            graph.getModel().execute(edit6);
            let blockPosition;
            if (self.selectedNode.newObj.blockPosition) {
              if (self.blockPositions) {
                if (typeof self.selectedNode.newObj.blockPosition === 'string' && self.blockPositions.has(self.selectedNode.newObj.blockPosition)) {
                  blockPosition = JSON.stringify(self.blockPositions.get(self.selectedNode.newObj.blockPosition));
                } else if (isArray(self.selectedNode.newObj.blockPosition) && self.blockPositions.has(JSON.stringify(self.selectedNode.newObj.blockPosition))) {
                  blockPosition = JSON.stringify(self.blockPositions.get(self.selectedNode.newObj.blockPosition));
                }
              }
            }

            const edit7 = new mxCellAttributeChange(
              obj.cell, 'blockPosition', blockPosition)
            graph.getModel().execute(edit7);

            const edit8 = new mxCellAttributeChange(
              obj.cell, 'forceJobAdmission', self.selectedNode.newObj.forceJobAdmission);
            graph.getModel().execute(edit8);

            const edit9 = new mxCellAttributeChange(
              obj.cell, 'tags', JSON.stringify(self.selectedNode.newObj.tags));
            graph.getModel().execute(edit9);

          } else if (self.selectedNode.type === 'If') {
            const predicate = self.selectedNode.newObj.predicate;
            self.validatePredicate(predicate, null, false);
            const edit = new mxCellAttributeChange(
              obj.cell, 'predicate', predicate);
            graph.getModel().execute(edit);
          } else if (self.selectedNode.type === 'When') {
            const predicate = self.selectedNode.newObj.predicate;
            self.validatePredicate(predicate, null, false);
            const edit = new mxCellAttributeChange(
              obj.cell, 'predicate', predicate);
            graph.getModel().execute(edit);
          } else if (self.selectedNode.type === 'Retry') {
            if (self.selectedNode.newObj.tries == 'unlimited') {
              self.selectedNode.newObj.maxTries = '';
            } else {
              if (!self.selectedNode.newObj.maxTries && self.selectedNode.newObj.maxTries !== 0) {
                self.selectedNode.newObj.maxTries = 1;
              }
              self.selectedNode.newObj.maxTries = self.selectedNode.newObj.maxTries > -1 ? self.selectedNode.newObj.maxTries : 1;
            }

            const edit = new mxCellAttributeChange(
              obj.cell, 'maxTries', self.selectedNode.newObj.maxTries);
            graph.getModel().execute(edit);
            let str = '';
            if (self.selectedNode.newObj.retryDelays && self.selectedNode.newObj.retryDelays.length > 0) {
              self.selectedNode.newObj.retryDelays = self.selectedNode.newObj.retryDelays.filter(item => {
                return !isNaN(self.workflowService.convertStringToDuration(item.value, true));
              });
              self.selectedNode.newObj.retryDelays = self.selectedNode.newObj.retryDelays.forEach((item, index) => {
                if (item.value || item.value == 0) {
                  str += self.workflowService.convertStringToDuration(item.value, true);
                  if (self.selectedNode.newObj.retryDelays.length - 1 !== index) {
                    str += ', ';
                  }
                }
              });
            }

            const edit2 = new mxCellAttributeChange(
              obj.cell, 'retryDelays', str);
            graph.getModel().execute(edit2);
          } else if (self.selectedNode.type === 'Cycle') {
            if (self.selectedNode.obj.schedule) {
              if (self.selectedNode.data.schedule && self.selectedNode.data.schedule.admissionTimeScheme) {
                let flag1 = true;
                if (self.selectedNode.repeatObject.TYPE === 'Periodic') {
                  if (!self.selectedNode.repeatObject.period) {
                    flag1 = false;
                  }
                } else if (self.selectedNode.repeatObject.TYPE === 'Continuous') {
                  if (!self.selectedNode.repeatObject.pause) {
                    flag1 = false;
                  }

                } else if (self.selectedNode.repeatObject.TYPE === 'Ticking') {
                  if (!self.selectedNode.repeatObject.interval) {
                    flag1 = false;
                  }
                }
                if (flag1) {
                  if (self.selectedNode.data.periodList) {
                    self.selectedNode.data.schedule.admissionTimeScheme.periods = self.workflowService.convertListToAdmissionTime(self.selectedNode.data.periodList);
                  }
                  if (!self.selectedNode.isEdit) {
                    const admissionTimeSchemeExists = self.selectedNode.obj.schedule.schemes.some(scheme => {
                      return JSON.stringify(scheme.admissionTimeScheme) === JSON.stringify(self.selectedNode.data.schedule.admissionTimeScheme);
                    });

                    if (!admissionTimeSchemeExists) {
                      self.selectedNode.obj.schedule.schemes.push({
                        repeat: self.workflowService.convertRepeatObject(self.selectedNode.repeatObject),
                        admissionTimeScheme: self.selectedNode.data.schedule.admissionTimeScheme
                      });
                    }
                  } else {
                    if (self.selectedNode.repeatObject.index || self.selectedNode.repeatObject.index === 0) {
                      self.selectedNode.obj.schedule.schemes[self.selectedNode.repeatObject.index].repeat = self.workflowService.convertRepeatObject(self.selectedNode.repeatObject);
                    }
                  }
                }
              }
              const edit = new mxCellAttributeChange(
                obj.cell, 'schedule', JSON.stringify(self.selectedNode.obj.schedule));
              graph.getModel().execute(edit);
            }
            const edit2 = new mxCellAttributeChange(
              obj.cell, 'onlyOnePeriod', self.selectedNode.newObj.onlyOnePeriod);
            graph.getModel().execute(edit2);
          } else if (self.selectedNode.type === 'AdmissionTime') {
            const edit = new mxCellAttributeChange(
              obj.cell,
              'admissionTimeScheme',
              JSON.stringify(self.selectedNode.newObj.admissionTimeScheme)
            );
            graph.getModel().execute(edit);
            const edit2 = new mxCellAttributeChange(
              obj.cell, 'skipIfNoAdmissionForOrderDay', self.selectedNode.newObj.skipIfNoAdmissionForOrderDay);
            graph.getModel().execute(edit2);
          } else if (self.selectedNode.type === 'ForkList') {
            if (self.selectedNode.radio1 === 'byListVariable' || !self.hasLicense) {
              const edit = new mxCellAttributeChange(
                obj.cell, 'children', self.selectedNode.newObj.children);
              graph.getModel().execute(edit);
              const edit2 = new mxCellAttributeChange(
                obj.cell, 'childToId', self.selectedNode.newObj.childToId);
              graph.getModel().execute(edit2);
              const edit5 = new mxCellAttributeChange(
                obj.cell, 'agentName', undefined);
              graph.getModel().execute(edit5);
              const edit6 = new mxCellAttributeChange(
                obj.cell, 'subagentClusterId', undefined);
              graph.getModel().execute(edit6);
              const edit7 = new mxCellAttributeChange(
                obj.cell, 'subagentClusterIdExpr', undefined);
              graph.getModel().execute(edit7);
            } else {
              const edit = new mxCellAttributeChange(
                obj.cell, 'children', undefined);
              graph.getModel().execute(edit);
              const edit2 = new mxCellAttributeChange(
                obj.cell, 'childToId', undefined);
              graph.getModel().execute(edit2);
              if (self.selectedNode.newObj.agentName1) {
                self.selectedNode.newObj.subagentClusterId = self.selectedNode.newObj.agentName;
                self.selectedNode.newObj.agentName = self.selectedNode.newObj.agentName1;
                delete self.selectedNode.newObj.agentName1;
              }
              if (self.selectedNode.radio === 'agent') {
                delete self.selectedNode.newObj.subagentClusterIdExpr;
              } else {
                delete self.selectedNode.newObj.agentName1;
                if (self.selectedNode.newObj.subagentClusterIdExpr) {
                  self.selectedNode.newObj.subagentClusterIdExpr = self.coreService.toStoredValue(self.selectedNode.newObj.subagentClusterIdExpr, 'V');
                }
              }
              const edit5 = new mxCellAttributeChange(
                obj.cell, 'agentName', self.selectedNode.newObj.agentName);
              graph.getModel().execute(edit5);
              const edit6 = new mxCellAttributeChange(
                obj.cell, 'subagentClusterId', self.selectedNode.newObj.subagentClusterId);
              graph.getModel().execute(edit6);
              const edit7 = new mxCellAttributeChange(
                obj.cell, 'subagentClusterIdExpr', self.selectedNode.newObj.subagentClusterIdExpr);
              graph.getModel().execute(edit7);
            }
            const edit8 = new mxCellAttributeChange(
              obj.cell, 'subagentIdVariable', self.selectedNode.newObj.subagentIdVariable);
            graph.getModel().execute(edit8);
            const edit3 = new mxCellAttributeChange(
              obj.cell, 'joinIfFailed', self.selectedNode.newObj.joinIfFailed);
            graph.getModel().execute(edit3);
            if (self.selectedNode.newObj.result && self.selectedNode.newObj.result.length > 0) {
              self.selectedNode.newObj.result = self.selectedNode.newObj.result.filter((argu) => {
                self.coreService.addSlashToString(argu, 'value');
                return !argu.invalid;
              });
              self.coreService.convertArrayToObject(self.selectedNode.newObj, 'result', true);
              if (self.selectedNode.newObj.result) {
                const edit4 = new mxCellAttributeChange(
                  obj.cell, 'result', JSON.stringify(self.selectedNode.newObj.result));
                graph.getModel().execute(edit4);
              }
            } else {
              const edit4 = new mxCellAttributeChange(
                obj.cell, 'result', null);
              graph.getModel().execute(edit4);
            }

          } else if (self.selectedNode.type === 'StickySubagent') {
            if (self.selectedNode.newObj.agentName1) {
              self.selectedNode.newObj.subagentClusterId = self.selectedNode.newObj.agentName;
              self.selectedNode.newObj.agentName = self.selectedNode.newObj.agentName1;
              delete self.selectedNode.newObj.agentName1;
            }
            if (self.selectedNode.radio === 'agent') {
              delete self.selectedNode.newObj.subagentClusterIdExpr;
            } else {
              delete self.selectedNode.newObj.agentName1;
              if (self.selectedNode.newObj.subagentClusterIdExpr) {
                self.selectedNode.newObj.subagentClusterIdExpr = self.coreService.toStoredValue(self.selectedNode.newObj.subagentClusterIdExpr, 'V');
              }
            }
            const edit5 = new mxCellAttributeChange(
              obj.cell, 'agentName', self.selectedNode.newObj.agentName);
            graph.getModel().execute(edit5);
            const edit6 = new mxCellAttributeChange(
              obj.cell, 'subagentClusterId', self.selectedNode.newObj.subagentClusterId);
            graph.getModel().execute(edit6);
            if (self.selectedNode.newObj.subagentClusterIdExpr) {
              self.selectedNode.newObj.subagentClusterIdExpr = self.coreService.toStoredValue(self.selectedNode.newObj.subagentClusterIdExpr, 'V');
            }
            const edit7 = new mxCellAttributeChange(
              obj.cell, 'subagentClusterIdExpr', self.selectedNode.newObj.subagentClusterIdExpr);
            graph.getModel().execute(edit7);

          } else if (self.selectedNode.type === 'Lock') {
            let demands = [];
            if (isArray(self.selectedNode.newObj.lockNames)) {
              self.selectedNode.newObj.lockNames.forEach((name) => {
                if (name) {
                  demands.push({
                    lockName: name,
                    count: (self.selectedNode.newObj.countProperty === 'shared') ? self.selectedNode.newObj[name] : undefined
                  })
                }
              })
            }
            const edit1 = new mxCellAttributeChange(
              obj.cell, 'demands', JSON.stringify(demands));
            graph.getModel().execute(edit1);
          } else if (self.selectedNode.type === 'ConsumeNotices') {
            let noticeBoardNames = self.selectedNode.newObj.noticeBoardNames;
            const edit1 = new mxCellAttributeChange(
              obj.cell, 'noticeBoardNames', noticeBoardNames);
            graph.getModel().execute(edit1);
            const edit2 = new mxCellAttributeChange(
              obj.cell, 'whenNotAnnounced', self.selectedNode.newObj.whenNotAnnounced);
            graph.getModel().execute(edit2);
          } else if (self.selectedNode.type === 'Fail') {
            const edit = new mxCellAttributeChange(
              obj.cell, 'outcome', JSON.stringify(self.selectedNode.newObj.outcome));
            graph.getModel().execute(edit);
            const edit2 = new mxCellAttributeChange(
              obj.cell, 'message', self.selectedNode.newObj.message);
            graph.getModel().execute(edit2);
            const edit3 = new mxCellAttributeChange(
              obj.cell, 'uncatchable', self.selectedNode.newObj.uncatchable);
            graph.getModel().execute(edit3);
          } else if (self.selectedNode.type === 'Sleep') {
            const edit1 = new mxCellAttributeChange(
              obj.cell, 'duration', self.selectedNode.newObj.duration);
            graph.getModel().execute(edit1);
          } else if (self.selectedNode.type === 'Finish') {
            const edit2 = new mxCellAttributeChange(
              obj.cell, 'message', self.selectedNode.newObj.message);
            graph.getModel().execute(edit2);
            const edit3 = new mxCellAttributeChange(
              obj.cell, 'unsuccessful', self.selectedNode.newObj.unsuccessful);
            graph.getModel().execute(edit3);
          } else if (self.selectedNode.type === 'Options') {
            const edit2 = new mxCellAttributeChange(
              obj.cell, 'stopOnFailure', self.selectedNode.newObj.stopOnFailure);
            graph.getModel().execute(edit2);
          } else if (self.selectedNode.type === 'ExpectNotices' || self.selectedNode.type === 'PostNotices') {
            let noticeBoardNames;
            if (self.selectedNode.type === 'ExpectNotices') {
              noticeBoardNames = self.selectedNode.newObj.noticeBoardNames;
              const edit1 = new mxCellAttributeChange(
                obj.cell, 'whenNotAnnounced', self.selectedNode.newObj.whenNotAnnounced);
              graph.getModel().execute(edit1);
            } else {
              if (isArray(self.selectedNode.newObj.noticeBoardNames)) {
                noticeBoardNames = self.selectedNode.newObj.noticeBoardNames.join(',');
              }
            }
            const edit1 = new mxCellAttributeChange(
              obj.cell, 'noticeBoardNames', noticeBoardNames);
            graph.getModel().execute(edit1);
          } else if (self.selectedNode.type === 'Prompt') {
            self.coreService.addSlashToString(self.selectedNode.newObj, 'question');
            const edit = new mxCellAttributeChange(
              obj.cell, 'question', self.selectedNode.newObj.question);
            graph.getModel().execute(edit);
          } else if (self.selectedNode.type === 'Fork') {
            const editJoin = new mxCellAttributeChange(
              obj.cell, 'joinIfFailed', self.selectedNode.newObj.joinIfFailed);
            graph.getModel().execute(editJoin);
            const edges = graph.getOutgoingEdges(obj.cell);
            for (let i = 0; i < edges.length; i++) {
              for (let j = 0; j < self.selectedNode.newObj.branches.length; j++) {
                if (self.selectedNode.newObj.branches[i].id && edges[i].id) {
                  const edit = new mxCellAttributeChange(
                    edges[i], 'displayLabel', self.selectedNode.newObj.branches[i].displayLabel || self.selectedNode.obj.branches[i].displayLabel);
                  graph.getModel().execute(edit);
                  if (self.selectedNode.newObj.branches[i].result && self.selectedNode.newObj.branches[i].result.length > 0) {
                    self.selectedNode.newObj.branches[i].result = self.selectedNode.newObj.branches[i].result.filter((argu) => {
                      self.coreService.addSlashToString(argu, 'value');
                      return !argu.invalid;
                    });
                    self.coreService.convertArrayToObject(self.selectedNode.newObj.branches[i], 'result', true);
                    if (self.selectedNode.newObj.branches[i].result) {
                      const edit2 = new mxCellAttributeChange(
                        edges[i], 'result', JSON.stringify(self.selectedNode.newObj.branches[i].result));
                      graph.getModel().execute(edit2);
                    }
                  } else {
                    const edit2 = new mxCellAttributeChange(
                      edges[i], 'result', null);
                    graph.getModel().execute(edit2);
                  }
                  break;
                }
              }
            }
          }
          const editLabel = new mxCellAttributeChange(
            obj.cell, 'label', self.selectedNode.newObj.label);
          graph.getModel().execute(editLabel);
        } finally {
          graph.getModel().endUpdate();
          if (obj.cell?.value?.tagName === 'Segment') {
            // Segment vertex is an invisible 2×2 anchor — just redraw the container overlay with the new label
            self.drawSegmentContainers(graph);
          }
          if (self.hasLicense) {
            if (self.selectedNode.type === 'ForkList') {
              self.updateForkListOrStickySubagentJobs(self.selectedNode, false);
            } else if (self.selectedNode.type === 'StickySubagent') {
              self.updateForkListOrStickySubagentJobs(self.selectedNode, true);
            }
          }
          if (flag) {
            self.updateJobs(graph, false);
          }
        }
      }
    }

    /**
     * Updates the properties panel
     */
    function selectionChanged(): void {
      self.isDisplay = false;
      if (self.selectedNode && self.permission.joc && self.permission.joc.inventory.manage) {
        if (self.selectedNode.type === 'Job' && self.selectedNode.periodList) {
          if (!self.selectedNode.job.admissionTimeScheme) {
            self.selectedNode.job.admissionTimeScheme = {};
          }
          self.selectedNode.job.admissionTimeScheme.periods = self.workflowService.convertListToAdmissionTime(self.selectedNode.periodList);
        } else if (self.selectedNode.type === 'AdmissionTime') {
          if (self.selectedNode.data && self.selectedNode.data.admissionTimeScheme) {
            if (self.selectedNode.data.periodList && self.selectedNode.data.periodList.length > 0) {
              self.selectedNode.data.admissionTimeScheme.periods =
                self.workflowService.convertListToAdmissionTime(
                  self.selectedNode.data.periodList
                );
            }

            if (self.selectedNode.newObj && self.selectedNode.newObj.admissionTimeScheme) {
              self.selectedNode.obj.admissionTimeScheme = self.coreService.clone(
                self.selectedNode.newObj.admissionTimeScheme
              );
            }
          }
        }

        self.cutOperation();
        self.error = false;
        if (self.selectedNode.job) {
          if (self.selectedNode.radio === 'agent') {
            delete self.selectedNode.job.subagentClusterIdExpr;
          } else {
            delete self.selectedNode.job.agentName1;
            if (self.selectedNode.job.subagentClusterIdExpr) {
              self.selectedNode.job.subagentClusterIdExpr = self.coreService.toStoredValue(self.selectedNode.job.subagentClusterIdExpr, 'V');
            }
          }

          self.selectedNode.job.withSubagentClusterIdExpr = self.selectedNode.radio == 'expression';
          delete self.selectedNode.radio;
        }
        self.dataService.reloadWorkflowError.next({error: self.error});
        self.selectedNode.newObj = self.coreService.clone(self.selectedNode.obj);
        if (self.selectedNode && self.selectedNode.type === 'Job') {
          if (self.selectedNode.newObj.defaultArguments) {
            if (isArray(self.selectedNode.newObj.defaultArguments)) {
              self.selectedNode.newObj.defaultArguments = self.selectedNode.newObj.defaultArguments.filter((argu) => {
                self.coreService.storeExpressionRow(argu, 'V');
                return !argu.invalid;
              });
            }
            if (self.selectedNode.newObj.defaultArguments.length > 0) {
              self.coreService.convertArrayToObject(self.selectedNode.newObj, 'defaultArguments', false);
            }
          }
        }
        if (self.selectedNode.type === 'If' || self.selectedNode.type === 'When') {
          self.selectedNode.newObj.predicate = self.selectedNode.newObj.predicate
        }

        if (self.selectedNode?.job?.executable?.TYPE) {
          if (self.selectedNode.job.executable.TYPE === 'Java' || self.selectedNode.job.executable.TYPE === 'JavaScript' || self.selectedNode.job.executable.TYPE === 'Python') {
            self.selectedNode.job.executable.TYPE = 'InternalExecutable';
          }
        }

        let isChange = true;

        if (isEqual(JSON.stringify(self.selectedNode.newObj), JSON.stringify(self.selectedNode.actualValue))) {
          isChange = false;
          if (self.selectedNode.type === 'Job') {
            let _job;
            for (let i = 0; i < self.jobs.length; i++) {
              if (self.selectedNode.job.jobName === self.jobs[i].name) {
                _job = self.jobs[i].value;
                break;
              }
            }
            if (_job) {
              const job = self.coreService.clone(self.selectedNode.job);
              delete job.jobName;
              if (job.documentationName == _job.documentationName && job.executable?.TYPE != _job.executable?.TYPE) {
                delete self.selectedNode.job.documentationName;
                delete _job.documentationName;
                delete self.selectedNode.job.documentationName1;
                delete _job.documentationName1;
              }
              if (job.defaultArguments) {
                self.coreService.convertArrayToObject(job, 'defaultArguments', true);
              }
              if (job.executable && job.executable.arguments) {
                self.coreService.convertArrayToObject(job.executable, 'arguments', true);
              }
              if (job.executable && job.executable.jobArguments) {
                self.coreService.convertArrayToObject(job.executable, 'jobArguments', true);
              }
              if (job.executable && job.executable.env) {
                self.coreService.convertArrayToObject(job.executable, 'env', true);
              }
              self.workflowService.checkReturnCodes(job);

              if (job.executable && isEmpty(job.executable.login)) {
                delete job.executable.login;
              }
              if (job.notification && isEmpty(job.notification.mail)) {
                if (!job.notification.types || job.notification.types.length === 0) {
                  delete job.notification;
                } else {
                  delete job.notification.mail;
                }
              }
              if (!job.defaultArguments || typeof job.defaultArguments === 'string' || job.defaultArguments.length === 0) {
                delete job.defaultArguments;
              }
              if (job.executable && (!job.executable.arguments || typeof job.executable.arguments === 'string' || job.executable.arguments.length === 0)) {
                delete job.executable.arguments;
              }
              if (job.executable && (!job.executable.jobArguments || typeof job.executable.jobArguments === 'string' || job.executable.jobArguments.length === 0)) {
                delete job.executable.jobArguments;
              }
              if (job.executable && (!job.executable.env || typeof job.executable.env === 'string' || job.executable.env.length === 0)) {
                delete job.executable.env;
              }
              if (!isEqual(JSON.stringify(_job), JSON.stringify(job))) {
                isChange = true;
              }
            } else {
              isChange = true;
            }
          }
        }
        if (isChange) {
          updateProperties(self.selectedNode);
        }
      }
      // Gets the selection cell
      const cell = graph.getSelectionCell();
      if (cell == null) {
        self.selectedNode = null;
      } else {
        const selectedCells = graph.getSelectionCells();
        if ((selectedCells.length == 2 && !self.workflowService.checkClosingCell(selectedCells[0].value.tagName) && !self.workflowService.checkClosingCell(selectedCells[1].value.tagName)) ||
          (selectedCells.length > 2)) {
          self.selectedNode = null;
          self.ref.markForCheck();
          return;
        }
        if (cell.value.tagName === 'Catch') {
          self.selectedNode = null;
          self.ref.markForCheck();
          return;
        }

        const obj: any = {
          label: cell.getAttribute('label')
        };
        let job: any;
        if (cell.value.tagName === 'Job') {
          if (self.selectedNode && cell.getAttribute('defaultArguments') && self.hasLicense && !self.inventoryConf.expertMode) {
            let obj: any = {
              data: {}
            };
            self.getObjectbyUuid(obj, cell.getAttribute('uuid'), true);
            if (obj.list) {
              checkEachIntructions(obj.list, obj.data);
            }
          }

          obj.jobName = cell.getAttribute('jobName');
          obj.defaultArguments = cell.getAttribute('defaultArguments');
          if (!obj.defaultArguments || isEmpty(obj.defaultArguments) || typeof obj.defaultArguments !== 'string') {
            obj.defaultArguments = {};
          } else {
            obj.defaultArguments = JSON.parse(obj.defaultArguments);
          }
          job = {
            jobName: obj.jobName
          };
        } else if (cell.value.tagName === 'AddOrder') {
          let argument = cell.getAttribute('arguments');
          if (!argument) {
            argument = [];
          } else {
            argument = JSON.parse(argument);
            argument = self.coreService.convertObjectToArray({argument}, 'argument');
            argument.forEach((arg) => {
              if (isArray(arg.value)) {
                arg.value.forEach((item, index) => {
                  for (const prop in arg.value[index]) {
                    arg.value[index][prop] = self.coreService.toShownValue(arg.value[index][prop], 'E');
                  }
                });
              } else {
                arg.value = self.coreService.toShownValue(arg.value, 'E');
              }
            });
          }
          let tags = cell.getAttribute('tags');
          if (!tags) {
            tags = [];
          }
          obj.arguments = argument;
          obj.tags = tags
          obj.argumentList = [];
          obj.workflowName = cell.getAttribute('workflowName');
          obj.startPosition = cell.getAttribute('startPosition');
          if (obj.startPosition && obj.startPosition != 'undefined' && typeof obj.startPosition == 'string') {
            obj.startPosition = JSON.parse(obj.startPosition);
          }
          obj.endPositions = cell.getAttribute('endPositions');
          if (obj.endPositions && obj.endPositions != 'undefined' && typeof obj.endPositions == 'string') {
            obj.endPositions = JSON.parse(obj.endPositions);
          }
          obj.blockPosition = cell.getAttribute('blockPosition');
          if (obj.blockPosition && obj.blockPosition != 'undefined' && typeof obj.blockPosition == 'string') {
            obj.blockPosition = JSON.parse(obj.blockPosition);
          }
          if (obj.tags && obj.tags != 'undefined' && typeof obj.tags == 'string') {
            obj.tags = JSON.parse(obj.tags);
          }

          const val1 = cell.getAttribute('remainWhenTerminated');
          obj.remainWhenTerminated = val1 == 'true';
          const val2 = cell.getAttribute('forceJobAdmission');
          obj.forceJobAdmission = val2 == 'true';
        } else if (cell.value.tagName === 'If' || cell.value.tagName === 'When') {
          obj.predicate = cell.getAttribute('predicate');
        } else if (cell.value.tagName === 'Retry') {
          obj.maxTries = cell.getAttribute('maxTries');
          obj.retryDelays = cell.getAttribute('retryDelays');
          obj.tries = ((obj.maxTries > 0 || obj.maxTries == 0) && (obj.maxTries !== '')) ? 'limited' : 'unlimited';
          if (obj.retryDelays == '0') {
            obj.retryDelays = [{value: '0'}];
          } else {
            if (obj.retryDelays && typeof obj.retryDelays == 'string') {
              const arr = obj.retryDelays.split(',');
              obj.retryDelays = [];
              arr.forEach((item) => {
                obj.retryDelays.push({value: self.workflowService.convertDurationToHour(item)});
              });
            } else {
              obj.retryDelays = [{value: ''}];
            }
          }
          if (obj.retryDelays?.length == 0) {
            obj.retryDelays = [{value: ''}];
          }
        } else if (cell.value.tagName === 'Cycle') {
          const val1 = cell.getAttribute('onlyOnePeriod');
          obj.onlyOnePeriod = val1 == 'true';
          obj.schedule = cell.getAttribute('schedule');
          if (!obj.schedule || isEmpty(obj.schedule) || typeof obj.schedule !== 'string') {
            obj.schedule = {};
          } else {
            try {
              obj.schedule = JSON.parse(obj.schedule);
            } catch (e) {
              obj.schedule = {};
            }
          }
        } else if (cell.value.tagName === 'AdmissionTime') {
          let admissionTimeScheme = cell.getAttribute('admissionTimeScheme');

          if (admissionTimeScheme && typeof admissionTimeScheme === 'string') {
            try {
              admissionTimeScheme = JSON.parse(admissionTimeScheme);
              if (typeof admissionTimeScheme === 'string') {
                admissionTimeScheme = JSON.parse(admissionTimeScheme);
              }
            } catch (e) {
              admissionTimeScheme = {periods: [], restrictedSchemes: []};
            }
          }

          if (!admissionTimeScheme || typeof admissionTimeScheme !== 'object') {
            admissionTimeScheme = {periods: [], restrictedSchemes: []};
          }

          obj.admissionTimeScheme = admissionTimeScheme;
          obj.skipIfNoAdmissionForOrderDay = cell.getAttribute('skipIfNoAdmissionForOrderDay');
          obj.skipIfNoAdmissionForOrderDay = obj.skipIfNoAdmissionForOrderDay == 'true';


        } else if (cell.value.tagName === 'ForkList') {
          let children = cell.getAttribute('children');
          if (children) {
            obj.children = children;
            obj.childToId = cell.getAttribute('childToId');
          } else {
            let subagentClusterId = cell.getAttribute('subagentClusterId');
            if (subagentClusterId) {
              obj.agentName = subagentClusterId;
              obj.agentName1 = cell.getAttribute('agentName');
            } else {
              obj.agentName = cell.getAttribute('agentName');
            }
            obj.subagentClusterIdExpr = cell.getAttribute('subagentClusterIdExpr');
            if (obj.subagentClusterIdExpr) {
              obj.subagentClusterIdExpr = self.coreService.toShownValue(obj.subagentClusterIdExpr, 'V');
            }
          }
          obj.subagentIdVariable = cell.getAttribute('subagentIdVariable');
          obj.joinIfFailed = cell.getAttribute('joinIfFailed');
          obj.joinIfFailed = obj.joinIfFailed == 'true';
          let resultObj = cell.getAttribute('result');
          if (resultObj) {
            resultObj = JSON.parse(resultObj);
            resultObj = self.coreService.convertObjectToArray({result: resultObj}, 'result');
            resultObj.forEach((arg) => {
              self.coreService.removeSlashToString(arg, 'value');
            });
          } else {
            resultObj = [];
          }
          obj.result = resultObj;
        } else if (cell.value.tagName === 'StickySubagent') {
          let subagentClusterId = cell.getAttribute('subagentClusterId');
          if (subagentClusterId) {
            obj.agentName = subagentClusterId;
            obj.agentName1 = cell.getAttribute('agentName');
          } else {
            obj.agentName = cell.getAttribute('agentName');
          }
          obj.subagentClusterIdExpr = cell.getAttribute('subagentClusterIdExpr');
          if (obj.subagentClusterIdExpr) {
            obj.subagentClusterIdExpr = self.coreService.toShownValue(obj.subagentClusterIdExpr, 'V');
          }
        } else if (cell.value.tagName === 'Options') {
          obj.stopOnFailure = cell.getAttribute('stopOnFailure');
          obj.stopOnFailure = obj.stopOnFailure == 'true';
        } else if (cell.value.tagName === 'Lock') {
          obj.lockNames = [];
          let demands = cell.getAttribute('demands');
          let isCountExist = false;
          if (demands) {
            demands = JSON.parse(demands);
            if (isArray(demands)) {
              demands.forEach((lock) => {
                obj.lockNames.push(lock.lockName);
                if (lock.count) {
                  isCountExist = true;
                }
                obj[lock.lockName] = lock.count;
              });
            }
          }
          obj.countProperty = isCountExist ? 'shared' : 'exclusive';
        } else if (cell.value.tagName === 'Fail') {
          let outcome = cell.getAttribute('outcome');
          if (!outcome) {
            outcome = {
              returnCode: 0
            };
          } else {
            outcome = JSON.parse(outcome);
          }
          obj.outcome = outcome;
          obj.message = cell.getAttribute('message');
          obj.uncatchable = cell.getAttribute('uncatchable');
          obj.uncatchable = obj.uncatchable == 'true';
        } else if (cell.value.tagName === 'Sleep') {
          obj.duration = cell.getAttribute('duration');
        } else if (cell.value.tagName === 'Finish') {
          obj.message = cell.getAttribute('message');
          obj.unsuccessful = cell.getAttribute('unsuccessful');
          if (obj.unsuccessful == 'true' || obj.unsuccessful == 'false') {
            obj.unsuccessful = obj.unsuccessful == 'true';
            obj.type = obj.unsuccessful ? 'unsuccessful' : 'successful';
          } else {
            delete obj.unsuccessful;
            delete obj.message;
            obj.type = 'unchanged';
          }
        } else if (cell.value.tagName === 'PostNotices') {
          obj.noticeBoardNames = cell.getAttribute('noticeBoardNames');
          if (obj.noticeBoardNames) {
            obj.noticeBoardNames = obj.noticeBoardNames.split(',');
          } else {
            obj.noticeBoardNames = [];
          }
        } else if (cell.value.tagName === 'ExpectNotices' || cell.value.tagName === 'ConsumeNotices') {
          obj.noticeBoardNames = cell.getAttribute('noticeBoardNames');
          self.coreService.removeSlashToString(obj, 'noticeBoardNames');
          if (obj.noticeBoardNames) {
            obj.noticeBoardNames = obj.noticeBoardNames.replace(/\s*(\|\||&&)\s*/g, ' $1 ');
          }
          obj.whenNotAnnounced = cell.getAttribute('whenNotAnnounced');
          setTimeout(() => {
            self.isDisplay = true;
            self.ref.markForCheck();
          }, 100);
        } else if (cell.value.tagName === 'Prompt') {
          obj.question = cell.getAttribute('question');
          self.coreService.removeSlashToString(obj, 'question');
        } else if (cell.value.tagName === 'Fork') {
          obj.joinIfFailed = cell.getAttribute('joinIfFailed');
          obj.joinIfFailed = obj.joinIfFailed == 'true';
          const edges = graph.getOutgoingEdges(cell);
          obj.branches = [];
          for (let i = 0; i < edges.length; i++) {
            if (edges[i].target.value.tagName !== 'Join') {
              let resultObj = edges[i].getAttribute('result');
              if (resultObj) {
                resultObj = JSON.parse(resultObj);
                resultObj = self.coreService.convertObjectToArray({result: resultObj}, 'result');
                resultObj.forEach((arg) => {
                  self.coreService.removeSlashToString(arg, 'value');
                });
              } else {
                resultObj = [];
              }
              obj.branches.push({
                id: edges[i].id,
                displayLabel: edges[i].getAttribute('displayLabel'),
                result: resultObj
              });
            }
          }
        }

        self.selectedNode = {
          path: self.data.path,
          type: cell.value.tagName,
          obj, cell,
          job,
          actualValue: self.coreService.clone(obj)
        };

        if (cell.value.tagName === 'ForkList') {
          self.selectedNode.radio1 = 'bySubagentCluster';
          if (obj.children || !self.hasLicense) {
            self.selectedNode.radio1 = 'byListVariable';
          }
          if (obj.subagentClusterIdExpr || (!obj.agentName1 && obj.agentName)) {
            self.selectedNode.radio = 'expression';
          } else {
            self.selectedNode.radio = 'agent';
          }
        } else if (cell.value.tagName === 'StickySubagent') {
          if (obj.subagentClusterIdExpr || (!obj.agentName1 && obj.agentName)) {
            self.selectedNode.radio = 'expression';
          } else {
            self.selectedNode.radio = 'agent';
          }
        }
        if (cell.value.tagName === 'AdmissionTime') {
          self.selectedNode.data = {
            periodList: [],
            admissionTimeScheme: obj.admissionTimeScheme,
            isFromCycle: false,
          };

          self.selectedNode.isEdit = false;

        }
        if (cell.value.tagName === 'Lock') {
          obj.lockNames = [];
          //self.getLimit();
          let demands = cell.getAttribute('demands');
          if (demands) {
            demands = JSON.parse(demands);
            if (isArray(demands)) {
              demands.forEach((item) => {
                if (item.lockName) {
                  obj.lockNames.push(item.lockName);
                }
              })
            }
          }
        } else if (cell.value.tagName === 'AddOrder') {
          self.getWorkflow();
        } else if (cell.value.tagName === 'ForkList') {
          self.getListOfVariables(obj);
        }
      }
      if (cell?.value?.tagName === 'ExpectNotices' || cell?.value?.tagName === 'ConsumeNotices') {
        if (self.selectedNode) {
          self.selectedNode.isTreeShow = false;
        }
        self.ref.markForCheck();
        setTimeout(() => {
          if (self.cm && self.cm.codeEditor) {
            setTimeout(() => {
              if (self.selectedNode && self.selectedNode.obj) {
                let arr = self.selectedNode.obj.noticeBoardNames?.split('\n') || [];
                const doc = self.cm.codeEditor.getDoc();
                const cursor = doc.getCursor();  // gets the line number in the cursor position
                doc.replaceRange('', cursor);
                cursor.line = arr.length > 0 ? arr.length - 1 : 0;
                cursor.ch = arr.length > 0 ? arr[arr.length - 1]?.length + 1 : 0;
                self.cm.codeEditor.focus();
                doc.setCursor(cursor);
              }
            }, 100);

            self.cm.codeEditor.setOption("extraKeys", {
              "Shift-Ctrl-Space": "autocomplete",
              "Tab": (cm) => {
                let spaces = '';
                let tabSize = parseInt(self.preferences.tabSize || 4);
                for (let i = 0; i < tabSize; i++) {
                  spaces += ' ';
                }
                cm.replaceSelection(spaces);
              },
              "Ctrl-Space": function (editor) {
                // Save contents
                const cursor = editor.getCursor();
                self.selectedNode.isTreeShow = true;
                self.ref.markForCheck();
                setTimeout(() => {
                  const dom = $('#show-tree');
                  dom?.css({
                    'opacity': '1',
                    'top': (cursor.line > 0 ? (cursor.line * 18.7) + 24 : 24) + 'px',
                    'left': '12px',
                    'width': 'calc(100% - 22px)'
                  });
                }, 0)
              }
            });
          }
        }, 500);
      }
    }

    function checkEachIntructions(list, job) {
      for (let i in list) {
        let flag = false;
        traverseFork(list[i], job.id, () => {
          flag = true;
          for (let k in self.jobs) {
            if (self.jobs[k].name == 'job') {
              self.jobs[k].value.agentName = list[i].agentName;
              self.jobs[k].value.agentName1 = list[i].subagentClusterId;
              if (list[i].TYPE == 'ForkList') {
                self.jobs[k].value.subagentClusterIdExpr = '$js7ForkListSubagentId';
              }
              break;
            }
          }

        });
        if (flag) {
          break;
        }
      }
    }

    function traverseFork(json, id, cb): void {
      if (json.instructions) {
        for (let x = 0; x < json.instructions.length; x++) {
          if (json.instructions[x].id == id) {
            cb();
            break;
          }
          if (json.instructions[x].instructions && json.instructions[x].TYPE !== 'ForkList' && json.instructions[x].TYPE !== 'StickySubagent') {
            traverseFork(json.instructions[x], id, cb);
          }
          if (json.instructions[x].catch) {
            if (json.instructions[x].catch.instructions && json.instructions[x].catch.instructions.length > 0) {
              traverseFork(json.instructions[x].catch, id, cb);
            }
          }
          if (json.instructions[x].then) {
            traverseFork(json.instructions[x].then, id, cb);
          }
          if (json.instructions[x].else) {
            traverseFork(json.instructions[x].else, id, cb);
          }
          if (json.instructions[x].branches) {
            for (let i = 0; i < json.instructions[x].branches.length; i++) {
              traverseFork(json.instructions[x].branches[i], id, cb);
            }
          }
        }
      }
    }

    /**
     * Function: paste the instruction to given target
     */
    function pasteInstruction(target): void {
      let source = target.id;
      let isFound = false;
      if (target.value.tagName === 'Connection') {
        if (self.workflowService.checkClosingCell(target.source.value.tagName)) {
          source = target.source.value.getAttribute('targetId');
        } else {
          source = target.source.id;
        }
      }

      let copyObject: any = [], targetObject: any, targetIndex = 0, isCatch = false;
      if (self.copyId.length == 0) {
        copyObject = self.coreService.clone(self.inventoryConf.copiedInstuctionObject);

        copyObject.forEach(cObject => {
          delete cObject.jobObject;
        });

      }

      if (target.value.tagName === 'Process') {
        if (self.workflow.configuration && !self.workflow.configuration.instructions) {
          self.workflow.configuration.instructions = [];
        }
      }

      function getObject(json, id) {
        if (json.instructions) {

          for (let x = 0; x < json.instructions.length; x++) {

            if (isFound && targetObject) {
              break;
            }
            if (json.instructions[x].uuid == id) {
              let copyObj = self.coreService.clone(json.instructions[x]);
              delete copyObj.uuid;
              isFound = true;
              copyObject.push(copyObj);
            }
            if (json.instructions[x].id == source && !targetObject) {
              if (json.instructions[x].TYPE == 'Fork' && target.value.tagName === 'Connection' && (target.source && !self.workflowService.checkClosingCell(target.source.value.tagName))) {
                for (let y = 0; y < json.instructions[x].branches.length; y++) {
                  if (json.instructions[x].branches[y].id === target.getAttribute('displayLabel')) {
                    targetObject = json.instructions[x].branches[y];
                    targetIndex = -1;
                    break;
                  }
                }
              } else {
                if (self.workflowService.isInstructionCollapsible(json.instructions[x].TYPE) && (target.source && !self.workflowService.checkClosingCell(target.source.value.tagName))) {
                  targetObject = json;
                  targetIndex = x;
                  if (json.instructions[x].TYPE === 'If') {
                    if (target.getAttribute('displayLabel') == 'then') {
                      targetObject = json.instructions[x].then;
                      targetIndex = -1;
                    } else if (target.getAttribute('displayLabel') == 'else') {
                      targetObject = json.instructions[x].else;
                      targetIndex = -1;
                    }
                  } else if (json.instructions[x].TYPE !== 'Fork') {
                    targetObject = json.instructions[x];
                    targetIndex = -1;
                  }
                } else {
                  targetObject = json;
                  targetIndex = x;
                }
              }
            }
            if (json.instructions[x].instructions) {
              getObject(json.instructions[x], id);
            }
            if (json.instructions[x].catch) {
              if (json.instructions[x].catch.id == source && !targetObject) {
                targetObject = json.instructions[x].catch;
                targetIndex = -1;
                isCatch = true;
              }
              if (json.instructions[x].catch.instructions && json.instructions[x].catch.instructions.length > 0) {
                getObject(json.instructions[x].catch, id);
              }
            }
            if (json.instructions[x].then) {

              getObject(json.instructions[x].then, id);
            }
            if (json.instructions[x].else) {

              getObject(json.instructions[x].else, id);
            }
            if (json.instructions[x].branches) {
              for (let i = 0; i < json.instructions[x].branches.length; i++) {
                getObject(json.instructions[x].branches[i], id);
              }
            }
          }
        }
      }

      function _dropOnObject() {
        const targetObj = targetObject.instructions[targetIndex];
        if (target.value.tagName === 'If') {
          if (!targetObj.then) {
            targetObj.then = {instructions: copyObject};
          } else if (!targetObj.else) {
            targetObj.else = {instructions: copyObject};
          }
        } else if (target.value.tagName === 'Fork') {
          let branchId;
          if (!targetObj.branches) {
            targetObj.branches = [];
          } else if (targetObj.branches.length > 0) {
            targetObj.branches = targetObj.branches.filter(branch => {
              return (branch.instructions && branch.instructions.length > 0);
            });
          }
          branchId = 'branch' + (targetObj.branches.length + 1);
          targetObj.branches.push({id: branchId, instructions: copyObject});
        } else if (self.workflowService.isOnlyInstruction(target.value.tagName)) {
          if (!targetObj.instructions) {
            targetObj.instructions = [];
          }
          targetObj.instructions = targetObj.instructions.concat(copyObject);
        } else if (target.value.tagName === 'Try' && !isCatch) {
          if (!targetObj.instructions) {
            targetObj.instructions = [];
          }
          targetObj.instructions = targetObj.instructions.concat(copyObject);
        } else if (isCatch) {
          if (!targetObj.catch.instructions) {
            targetObj.catch.instructions = [];
          }
          targetObj.catch.instructions = targetObj.catch.instructions.concat(copyObject);
        }
      }

      if (self.workflow.configuration && self.workflow.configuration.instructions && self.workflow.configuration.instructions.length > 0) {
        if (self.copyId.length > 0) {
          self.copyId.forEach(id => {
            isFound = false;
            getObject(self.workflow.configuration, id);
          });
        } else {
          getObject(self.workflow.configuration, source);
        }
      }

      if (!targetObject) {
        targetIndex = -1;
        targetObject = self.workflow.configuration;
      }

      if ((copyObject[0].TYPE === 'When' || copyObject[0].TYPE === 'ElseWhen') && (targetObject.TYPE === 'When' || targetObject.TYPE === 'ElseWhen')) {
        return
      }
      if (copyObject && copyObject.length > 0) {
        let ignore = false;
        copyObject.forEach((copyObj, index) => {
          generateCopyObject(copyObj);
          if (copyObj.jobs) {
            delete copyObj.jobs;
          }
          if (!ignore) {
            updateIdRecursively(copyObj, 20);
            if (target.value.tagName !== 'Connection' && copyObj && targetIndex > -1) {
              ignore = true;
              _dropOnObject();
            } else {
              if (targetObject && targetObject.instructions && copyObj) {
                targetObject.instructions.splice(targetIndex + 1 + index, 0, copyObj);
              }
            }
          }
          if (index == copyObject.length - 1) {
            self.updateXMLJSON(true);
            if (copyObj.id) {
              setTimeout(() => {
                graph.setSelectionCell(graph.getModel().getCell(copyObj.id));
                customizedChangeEvent();
              }, 0);
            }
          }
        });
      }
    }

    function updateIdRecursively(obj, multiplier) {
      if (obj && obj.id) {
        obj.id = (parseInt(obj.id) * multiplier).toString();

        if (obj.uuid) {
          const randomSuffix = Math.random().toString(36).slice(-3);
          obj.uuid = obj.uuid.slice(0, -3) + randomSuffix;
        } else {
        }
      }
      if (obj.TYPE === 'Try') {
        if (obj.catch) {
          obj.catch.instructions.forEach((child) => {
            updateIdRecursively(child, multiplier)
          })
        }
      }
      if (obj && Array.isArray(obj.instructions)) {
        obj.instructions.forEach((child) => updateIdRecursively(child, multiplier));
      }
    }


    function checkCopyName(jobName): string {
      let str = jobName;
      const jobs = JSON.parse((JSON.stringify(self.jobs)));

      function recursivelyCheck(name): void {
        for (let i = 0; i < jobs.length; i++) {
          if (jobs[i].name == name) {
            let tName;
            if (name.match(/_copy_\d+/)) {
              const arr = name.split('copy_');
              let num = arr[arr.length - 1];
              num = parseInt(num, 10) || 0;
              tName = name.substring(0, name.lastIndexOf('_copy')) + '_copy' + '_' + (num + 1);
            } else {
              tName = name + '_copy_1';
            }
            str = tName;
            jobs.splice(i, 1);
            recursivelyCheck(tName);
            break;
          }
        }
      }

      recursivelyCheck(str);
      return str;
    }

    function getJob(name): string {
      let job: any = {};
      let newName;
      let flag = true;
      newName = checkCopyName(name);
      for (let i = 0; i < self.jobs.length; i++) {
        if (newName === self.jobs[i].name) {
          flag = false;
          break;
        }
        if (name === self.jobs[i].name) {
          job = {name: newName, value: self.jobs[i].value};
        }
      }

      if (flag) {

        if (self.inventoryConf.copiedInstuctionObject && self.inventoryConf.copiedInstuctionObject.length > 0) {
          for (let x in self.inventoryConf.copiedInstuctionObject) {

            if (self.inventoryConf.copiedInstuctionObject[x].jobName === name) {
              job = {name: newName, value: self.inventoryConf.copiedInstuctionObject[x].jobObject || {}};
              break;
            }
          }
        }
        if (!job.name) {
          job = {name: newName, value: {}};
          if (self.inventoryConf.copiedInstuctionObject && self.inventoryConf.copiedInstuctionObject.length > 0) {
            for (let x in self.inventoryConf.copiedInstuctionObject) {
              if (self.inventoryConf.copiedInstuctionObject[x].jobs && self.inventoryConf.copiedInstuctionObject[x].jobName === name) {
                updateMissingJobs(self.inventoryConf.copiedInstuctionObject[x].jobs, job, name);
                break;
              } else if (self.inventoryConf.copiedInstuctionObject[x].jobs && self.inventoryConf.copiedInstuctionObject[x].jobs.length > 0 && !self.inventoryConf.copiedInstuctionObject[x].jobName) {
                updateMissingJobs(self.inventoryConf.copiedInstuctionObject[x].jobs, job, name);
              }
            }
          }
        }
        self.jobs.push(job);
      }
      return newName;
    }

    function updateMissingJobs(jobs, job, name): void {
      for (let j = 0; j < jobs.length; j++) {
        if (jobs[j].name === name) {
          if (jobs[j].value && jobs[j].value.executable) {
            job.value = jobs[j].value;
          }
          jobs.splice(j, 1);
          break;
        }
      }
    }

    function generateCopyObject(copyObject): void {
      function recursion(json): void {
        if (json.instructions) {
          for (let x = 0; x < json.instructions.length; x++) {
            json.instructions[x].uuid = undefined;
            if (json.instructions[x].TYPE === 'Job') {
              json.instructions[x].jobName = getJob(json.instructions[x].jobName);
              json.instructions[x].label = json.instructions[x].jobName;
            }
            if (json.instructions[x].instructions) {
              recursion(json.instructions[x]);
            }

            if (json.instructions[x].catch) {
              json.instructions[x].uuid = undefined;
              if (json.instructions[x].catch.instructions && json.instructions[x].catch.instructions.length > 0) {
                recursion(json.instructions[x].catch);
              }
            }
            if (json.instructions[x].then && json.instructions[x].then.instructions) {
              recursion(json.instructions[x].then);
            }
            if (json.instructions[x].else && json.instructions[x].else.instructions) {
              recursion(json.instructions[x].else);
            }
            if (json.instructions[x].branches) {
              for (let i = 0; i < json.instructions[x].branches.length; i++) {
                if (json.instructions[x].branches[i].instructions) {
                  recursion(json.instructions[x].branches[i]);
                }
              }
            }
            if (json.instructions[x] && json.instructions[x].jobTags && json.instructions[x].jobTags.length > 0) {
              self.storeJobTags(self.workflow.path, json.instructions[x]);
            }
          }
        }
      }

      if (copyObject.TYPE === 'Job') {
        copyObject.jobName = getJob(copyObject.jobName);
        copyObject.label = copyObject.jobName;
        if (copyObject && copyObject.jobTags && copyObject.jobTags.length > 0) {
          self.storeJobTags(self.workflow.path, copyObject);
        }
      } else if (copyObject.TYPE === 'Fork') {
        if (copyObject.branches) {
          for (let i = 0; i < copyObject.branches.length; i++) {
            if (copyObject.branches[i].instructions) {
              recursion(copyObject.branches[i]);
            }
          }
        }
      } else if (copyObject.TYPE === 'If') {
        if (copyObject.then && copyObject.then.instructions) {
          recursion(copyObject.then);
        }
        if (copyObject.else && copyObject.else.instructions) {
          recursion(copyObject.else);
        }
      } else if (self.workflowService.isOnlyInstruction(copyObject.TYPE) || copyObject.TYPE === 'Try') {
        recursion(copyObject);
      }
    }

    function customizedChangeEvent(): void {
      const cell = graph.getSelectionCell();
      const cells = graph.getSelectionCells();
      if (cells.length > 0) {
        const lastCell = cells[cells.length - 1];
        if (lastCell) {
          const targetId = self.nodeMap.get(lastCell.id);
          if (targetId) {
            graph.addSelectionCell(graph.getModel().getCell(targetId));
          } else {
            let flag = false;
            if (cells.length > 1) {
              const secondLastCell = cells[cells.length - 2];
              const lName = secondLastCell.value.tagName;
              if (self.workflowService.isInstructionCollapsible(lName) || lName === 'Catch') {
                flag = true;
              }
            }
            if (!flag && (self.workflowService.checkClosingCell(lastCell.value.tagName))) {
              graph.removeSelectionCell(lastCell);
            }
          }
        }
      }

      if (cell && (self.workflowService.checkClosingCell(cell.value.tagName) || cell.value.tagName === 'Connection'
        || cell.value.tagName === 'Process' || cell.value.tagName === 'Catch')) {
        graph.clearSelection();
        return;
      }
      if (cell && cells.length === 1) {
        setTimeout(() => {
          if (self.workflowService.isInstructionCollapsible(cell.value.tagName)) {
            const targetId = self.nodeMap.get(cell.id);
            if (targetId) {
              graph.addSelectionCell(graph.getModel().getCell(targetId));
            }

          }
        }, 0);
      }
      if (cells.length < 2) {
        selectionChanged();
      } else if (cells.length === 2) {
        if (checkClosedCellWithSourceCell(cells[0], cells[1]) && !((cells[0].value.tagName === 'Try' && cells[1].value.tagName === 'Catch') ||
          (cells[0].value.tagName === 'Catch' && cells[1].value.tagName === 'EndTry'))) {
          selectionChanged();
        }
      }
    }

    function createEndVertex(parent, tagName, id?): any {
      let endTag = 'End' + tagName;
      let closeTag = 'close' + tagName;
      let lastEndTag = tagName.substring(0, 1).toLowerCase() + tagName.substring(1, tagName.length) + 'End';
      if (tagName == 'ForkList') {
        return graph.insertVertex(parent, null, getCellNode(endTag, lastEndTag, id), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, closeTag);
      }
      if (tagName === 'Segment') {
        return graph.insertVertex(parent, null, getCellNode(endTag, lastEndTag, id), 0, 0, 2, 2, closeTag);
      }
      return graph.insertVertex(parent, null, getCellNode(endTag, lastEndTag, id), 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, closeTag);
    }

    /**
     * Function: Check and create clicked instructions
     */
    function createClickInstruction(title, targetCell) {
      if (self.selectedCellId) {
        const cell = graph.getModel().getCell(self.selectedCellId);
        if (mxDragSource.prototype.currentHighlight != null && cell) {
          self.selectedCellId = '';
          if (mxDragSource.prototype.currentHighlight != null) {
            mxDragSource.prototype.currentHighlight.destroy();
            mxDragSource.prototype.currentHighlight = null;
          }
        }
      }
      if (title.match('fork-list')) {
        let flag = checkNestedForkList(targetCell);
        if (!flag) {
          return;
        }
      }
      if ((targetCell.value.tagName === 'ForkList' || targetCell.value.tagName === 'StickySubagent') && title.match('fork.')) {
        return;
      }
      mxToolbar.prototype.selectedMode = undefined;
      if (title.match('paste')) {
        if (self.copyId.length > 0 || (self.inventoryConf.copiedInstuctionObject && self.inventoryConf.copiedInstuctionObject.length > 0)) {
          pasteInstruction(targetCell);
        } else if (self.cutCell.length > 0) {
          const tagName = targetCell.value.tagName;
          if (tagName === 'Connection' || self.workflowService.isInstructionCollapsible(tagName) || tagName === 'Catch') {
            if (tagName === 'Connection') {
              let sourceId = targetCell.source.id;
              let targetId = targetCell.target.id;
              if (self.workflowService.checkClosingCell(targetCell.source.value.tagName)) {
                sourceId = targetCell.source.value.getAttribute('targetId');
              } else if (targetCell.source.value.tagName === 'Process' && targetCell.source.getAttribute('title') === 'start') {
                sourceId = 'start';
              }
              if (self.workflowService.checkClosingCell(targetCell.target.value.tagName)) {
                targetId = targetCell.target.value.getAttribute('targetId');
              } else if (targetCell.target.value.tagName === 'Process' && targetCell.target.getAttribute('title') === 'start') {
                targetId = 'start';
              }
              self.droppedCell = {
                target: {source: sourceId, target: targetId, parent: targetCell.getParent()},
                cells: self.cutCell,
                type: targetCell.value.getAttribute('type')
              };
            } else {
              self.droppedCell = {target: targetCell.id, cells: self.cutCell};
            }
          }
        }
        if (self.droppedCell) {
          rearrangeCell(self.droppedCell);
          self.droppedCell = null;
        }
        return;
      }

      if (!targetCell) {
        result = '';
        return;
      }

      self.skipXMLToJSONConversion = false;
      const flag = result === 'valid' || result === 'select';
      if (flag) {
        let defaultParent = targetCell;
        if (targetCell.value.tagName === 'Process' || targetCell.value.tagName === 'Connection' || targetCell.value.tagName === 'Catch') {
          defaultParent = targetCell.getParent();
        }
        let clickedCell: any, _node: any, v1, v2, displayLabel = '';
        if (title.match('job')) {
          _node = doc.createElement('Job');
          _node.setAttribute('jobName', 'job');
          _node.setAttribute('uuid', self.coreService.create_UUID());
          clickedCell = graph.insertVertex(defaultParent, null, _node, 0, 0, WorkflowService.JOB_WIDTH, WorkflowService.JOB_HEIGHT, 'job');
        } else if (title.match('finish')) {
          _node = doc.createElement('Finish');
          _node.setAttribute('displayLabel', 'finish');
          _node.setAttribute('uuid', self.coreService.create_UUID());
          clickedCell = graph.insertVertex(defaultParent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, 'finish');
        } else if (title.match('fail')) {
          _node = doc.createElement('Fail');
          _node.setAttribute('displayLabel', 'fail');
          _node.setAttribute('uuid', self.coreService.create_UUID());
          clickedCell = graph.insertVertex(defaultParent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, 'fail');
        } else if (title.match('break')) {
          _node = doc.createElement('Break');
          _node.setAttribute('displayLabel', 'break');
          _node.setAttribute('uuid', self.coreService.create_UUID());
          clickedCell = graph.insertVertex(defaultParent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, 'break');
        } else if (title.match('sleep')) {
          _node = doc.createElement('Sleep');
          _node.setAttribute('displayLabel', 'sleep');
          _node.setAttribute('uuid', self.coreService.create_UUID());
          clickedCell = graph.insertVertex(defaultParent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, 'sleep');
        } else if (title.match('addOrder')) {
          _node = doc.createElement('AddOrder');
          _node.setAttribute('displayLabel', 'addOrder');
          _node.setAttribute('uuid', self.coreService.create_UUID());
          clickedCell = graph.insertVertex(defaultParent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'addOrder');
        } else if (title.match('fork-list')) {
          _node = doc.createElement('ForkList');
          _node.setAttribute('displayLabel', 'forkList');
          _node.setAttribute('uuid', self.coreService.create_UUID());
          clickedCell = graph.insertVertex(defaultParent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'forkList');
        } else if (title.match('fork')) {
          _node = doc.createElement('Fork');
          _node.setAttribute('displayLabel', 'fork');
          _node.setAttribute('uuid', self.coreService.create_UUID());
          clickedCell = graph.insertVertex(defaultParent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, 'fork');
        } else if (title.match('caseWhen')) {
          _node = doc.createElement('CaseWhen');
          _node.setAttribute('displayLabel', 'caseWhen');
          _node.setAttribute('uuid', self.coreService.create_UUID());
          clickedCell = graph.insertVertex(defaultParent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'caseWhen');
        } else if (title.match('if')) {
          _node = doc.createElement('If');
          _node.setAttribute('displayLabel', 'if');
          _node.setAttribute('predicate', '$returnCode > 0');
          _node.setAttribute('uuid', self.coreService.create_UUID());
          clickedCell = graph.insertVertex(defaultParent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'if');
        } else if (title.match('when')) {
          _node = doc.createElement('When');
          _node.setAttribute('displayLabel', 'when');
          _node.setAttribute('predicate', '$returnCode > 0');
          _node.setAttribute('uuid', self.coreService.create_UUID());
          clickedCell = graph.insertVertex(defaultParent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'when');
        } else if (title.match('retry')) {
          _node = doc.createElement('Retry');
          _node.setAttribute('displayLabel', 'retry');
          _node.setAttribute('maxTries', '10');
          _node.setAttribute('retryDelays', '60');
          _node.setAttribute('uuid', self.coreService.create_UUID());
          clickedCell = graph.insertVertex(defaultParent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'retry');
        } else if (title.match('cycle')) {
          _node = doc.createElement('Cycle');
          _node.setAttribute('displayLabel', 'cycle');
          _node.setAttribute('uuid', self.coreService.create_UUID());
          clickedCell = graph.insertVertex(defaultParent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'cycle');
        } else if (title.match('elseWhen')) {
          _node = doc.createElement('ElseWhen');
          _node.setAttribute('displayLabel', 'elseWhen');
          _node.setAttribute('uuid', self.coreService.create_UUID());
          clickedCell = graph.insertVertex(defaultParent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'elseWhen');
        } else if (title.match('lock')) {
          _node = doc.createElement('Lock');
          _node.setAttribute('displayLabel', 'lock');
          _node.setAttribute('uuid', self.coreService.create_UUID());
          clickedCell = graph.insertVertex(defaultParent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, 'lock');
        } else if (title.match('sticky')) {
          _node = doc.createElement('StickySubagent');
          _node.setAttribute('displayLabel', 'stickySubagent');
          _node.setAttribute('uuid', self.coreService.create_UUID());
          clickedCell = graph.insertVertex(defaultParent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, 'stickySubagent');
        } else if (title.match('consume')) {
          _node = doc.createElement('ConsumeNotices');
          _node.setAttribute('displayLabel', 'consumeNotices');
          _node.setAttribute('uuid', self.coreService.create_UUID());
          clickedCell = graph.insertVertex(defaultParent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, 'consumeNotices');
        } else if (title.match('options')) {
          _node = doc.createElement('Options');
          _node.setAttribute('displayLabel', 'options');
          _node.setAttribute('uuid', self.coreService.create_UUID());
          clickedCell = graph.insertVertex(defaultParent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, 'options');
        } else if (title.match('segment')) {
          _node = doc.createElement('Segment');
          _node.setAttribute('displayLabel', 'segment');
          _node.setAttribute('uuid', self.coreService.create_UUID());
          clickedCell = graph.insertVertex(defaultParent, null, _node, 0, 0, 2, 2, 'segment');
        } else if (title.match('admissionTime')) {
          _node = doc.createElement('AdmissionTime');
          _node.setAttribute('displayLabel', 'admissionTime');
          _node.setAttribute('uuid', self.coreService.create_UUID());
          clickedCell = graph.insertVertex(defaultParent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, 'admissionTime');
        } else if (title.match('try')) {
          _node = doc.createElement('Try');
          _node.setAttribute('displayLabel', 'try');
          _node.setAttribute('uuid', self.coreService.create_UUID());
          clickedCell = graph.insertVertex(defaultParent, null, _node, 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'try');
        } else if (title.match('await')) {
          _node = doc.createElement('ExpectNotices');
          _node.setAttribute('displayLabel', 'expectNotices');
          _node.setAttribute('uuid', self.coreService.create_UUID());
          clickedCell = graph.insertVertex(defaultParent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, 'expectNotices');
        } else if (title.match('publish')) {
          _node = doc.createElement('PostNotices');
          _node.setAttribute('displayLabel', 'postNotices');
          _node.setAttribute('uuid', self.coreService.create_UUID());
          clickedCell = graph.insertVertex(defaultParent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, 'postNotices');
        } else if (title.match('prompt')) {
          _node = doc.createElement('Prompt');
          _node.setAttribute('displayLabel', 'prompt');
          _node.setAttribute('uuid', self.coreService.create_UUID());
          clickedCell = graph.insertVertex(defaultParent, null, _node, 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, 'prompt');
        }
        if (targetCell.value.tagName !== 'Connection') {
          if (result === 'select') {
            if (selectedCellsObj) {
              targetCell = null;
            }
            moveSelectedCellToDroppedCell(targetCell, clickedCell, selectedCellsObj);
            selectedCellsObj = null;
          } else {
            addInstructionToCell(clickedCell, targetCell);
          }
          targetCell = null;
          dropTarget = null;
          graph.clearSelection();
          setTimeout(() => {
            if (v1) {
              graph.setSelectionCells([clickedCell, v1]);
            } else {
              graph.setSelectionCells([clickedCell]);
            }
            customizedChangeEvent();
          }, 0);
        } else {
          graph.clearSelection();
          if (targetCell.source) {
            if (targetCell.source.getParent().id !== '1') {
              const _type = targetCell.getAttribute('type') || targetCell.getAttribute('displayLabel');
              if (!(_type === 'retry' || _type === 'cycle' || _type === 'elseWhen' || _type === 'lock' || _type === 'options' || _type === 'admissionTime' || _type === 'consumeNotices' || _type === 'then' || _type === 'else' || _type === 'branch' || _type === 'try' || _type === 'catch' || _type === 'segment')) {
                targetCell.setParent(targetCell.source.getParent());
                clickedCell.setParent(targetCell.source.getParent());
              }
            }
          }
          displayLabel = targetCell.getAttribute('type') || targetCell.getAttribute('displayLabel') || '';
          if (self.workflowService.isInstructionCollapsible(clickedCell.value.tagName)) {
            const parent = targetCell.getParent() || graph.getDefaultParent();
            if (clickedCell.value.tagName === 'Fork') {
              v1 = graph.insertVertex(parent, null, getCellNode('Join', 'join', null), 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, 'join');
            } else if (clickedCell.value.tagName === 'CaseWhen') {
              v1 = graph.insertVertex(parent, null, getCellNode('EndCase', 'caseEnd', null), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'caseWhen');
              const v2 = graph.insertVertex(clickedCell, null, getCellNode('When', 'when', null), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'when');
              const v3 = graph.insertVertex(parent, null, getCellNode('WhenEnd', 'whenEnd', null), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'when');
              graph.insertEdge(parent, null, getConnectionNode(''), clickedCell, v2);
              graph.insertEdge(parent, null, getConnectionNode('endWhen'), v2, v3);
              graph.insertEdge(parent, null, getConnectionNode('endCase'), v3, v1);
            } else if (clickedCell.value.tagName === 'If') {
              v1 = graph.insertVertex(parent, null, getCellNode('EndIf', 'ifEnd', null), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'if');
            } else if (clickedCell.value.tagName === 'When') {
              v1 = graph.insertVertex(parent, null, getCellNode('EndWhen', 'whenEnd', null), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'when');
            } else if (clickedCell.value.tagName === 'Retry') {
              v1 = graph.insertVertex(parent, null, getCellNode('EndRetry', 'retryEnd', null), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'retry');
            } else if (clickedCell.value.tagName === 'ForkList' || clickedCell.value.tagName === 'Lock' || clickedCell.value.tagName === 'StickySubagent' ||
              clickedCell.value.tagName === 'Options' || clickedCell.value.tagName === 'Segment' ||
              clickedCell.value.tagName === 'AdmissionTime' || clickedCell.value.tagName === 'ConsumeNotices') {
              v1 = createEndVertex(parent, clickedCell.value.tagName);
            } else if (clickedCell.value.tagName === 'Cycle') {
              v1 = graph.insertVertex(parent, null, getCellNode('EndCycle', 'cycleEnd', null), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'cycle');
            } else if (clickedCell.value.tagName === 'ElseWhen') {
              v1 = graph.insertVertex(parent, null, getCellNode('EndElse', 'elseEnd', null), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'elseWhen');
            } else {
              v1 = graph.insertVertex(parent, null, getCellNode('EndTry', 'tryEnd', null), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'try');
              v2 = graph.insertVertex(clickedCell, null, getCellNode('Catch', 'catch', null), 0, 0, WorkflowService.CATCH_WIDTH, WorkflowService.CATCH_HEIGHT, 'dashRectangle');
              graph.insertEdge(parent, null, getConnectionNode('try'), clickedCell, v2);
              graph.insertEdge(parent, null, getConnectionNode('endTry'), v2, v1);
            }

            graph.insertEdge(parent, null, getConnectionNode(displayLabel), targetCell.source, clickedCell);
            if (clickedCell.value.tagName !== 'Try') {
              graph.insertEdge(parent, null, getConnectionNode(''), clickedCell, v1);
            }
            graph.insertEdge(parent, null, getConnectionNode(''), v1, targetCell.target);
            graph.getModel().remove(targetCell);

            setTimeout(() => {
              graph.getModel().beginUpdate();
              try {
                if (clickedCell.id && v1.id) {
                  self.nodeMap.set(clickedCell.id, v1.id);
                }
                const targetId = new mxCellAttributeChange(
                  v1, 'targetId',
                  clickedCell.id);
                graph.getModel().execute(targetId);
                if (v2) {
                  const targetId2 = new mxCellAttributeChange(
                    v2, 'targetId', clickedCell.id);
                  graph.getModel().execute(targetId2);
                }
              } finally {
                graph.getModel().endUpdate();
              }
              checkConnectionLabel(clickedCell, targetCell, false);
            }, 0);
          } else {
            graph.insertEdge(defaultParent, null, getConnectionNode(displayLabel), targetCell.source, clickedCell);
            const e1 = graph.insertEdge(defaultParent, null, getConnectionNode(displayLabel), clickedCell, targetCell.target);
            graph.getModel().remove(targetCell);
            setTimeout(() => {
              checkConnectionLabel(clickedCell, e1, true);
            }, 0);
          }
          if (v1) {
            graph.setSelectionCells([clickedCell, v1]);
          } else {
            graph.setSelectionCells([clickedCell]);
          }
          customizedChangeEvent();
        }
        WorkflowService.executeLayout(graph, self.preferences);
        self.drawSegmentContainers(graph);
      }
      result = '';
    }

    /**
     * Function: To validate instruction is valid for drop or not
     */
    function checkValidTarget(targetCell, title): string {

      if (targetCell?.value?.tagName === 'SegmentContainer') {
        const segId = targetCell.value.getAttribute('segmentId');
        const segCell = segId ? graph.getModel().getCell(segId) : null;
        if (segCell && segCell.edges) {
          const hasInstruction = segCell.edges.some((e: any) =>
            e.source?.id === segCell.id && e.target &&
            !self.workflowService.checkClosingCell(e.target.value?.tagName)
          );
          return hasInstruction ? 'inValid' : 'valid';
        }
        return 'valid';
      }
      const tagName = targetCell.value.tagName;
      if (tagName === 'Process') {
        if (targetCell.getAttribute('title') === 'start' || targetCell.getAttribute('title') === 'end') {
          return 'return';
        }
      } else if (tagName === 'Connector' || title === 'Connect' || self.workflowService.checkClosingCell(tagName)) {
        return 'return';
      }
      let flg = false;
      if (title) {
        title = title.toLowerCase();
        if ((tagName === 'ForkList' || tagName === 'StickySubagent') && title.match('fork.')) {
          return 'inValid';
        }
        if (title.match('fork') || title.match('caseWhen') || title.match('retry') || title.match('cycle') || title.match('consume') || title.match('lock') || title.match('options') || title.match('admissionTime') || title.match('try') || title.match('if') || title.match('when') || title.match('elseWhen') || title.match('segment')) {
          const selectedCell = graph.getSelectionCell();
          if (selectedCell) {
            const cells = graph.getSelectionCells();
            if (cells.length > 1) {
              selectedCellsObj = isCellSelectedValid(cells);
              if (selectedCellsObj.invalid) {
                return 'inValid';
              }
            }
            if (selectedCell.id === targetCell.id || (selectedCellsObj && selectedCellsObj.ids && selectedCellsObj.ids.length > 0 && selectedCellsObj.ids.indexOf(targetCell.id) > -1)) {
              // flg = true;
              if (targetCell.id == self.selectedCellId) {
                return 'select';
              }
            }
          }
        }
      }
      if (!flg) {
        if (tagName !== 'Connection') {
          if (self.workflowService.isSingleInstruction(tagName)) {
            for (let i = 0; i < targetCell.edges.length; i++) {
              if (targetCell.edges[i].target.id !== targetCell.id) {
                return 'inValid';
              }
            }
          } else if (tagName === 'If') {
            if (targetCell.edges.length > 2) {
              return 'inValid';
            }
          } else if (tagName === 'CaseWhen') {
            if (targetCell.edges.length > 1) {
              return 'inValid';
            }
          } else if ((tagName === 'ElseWhen' || tagName === 'When') && (title.match('elseWhen') || title.match('when'))) {
            return 'inValid';
          } else if (self.workflowService.checkClosingCell(targetCell.value.tagName)) {
            if (targetCell.edges.length > 1) {
              for (let i = 0; i < targetCell.edges.length; i++) {
                if (targetCell.edges[i].target.id !== targetCell.id) {
                  return 'inValid';
                }
              }
            }
          } else if (self.workflowService.isOnlyInstruction(tagName)) {
            let flag1 = false;
            if (targetCell.edges && targetCell.edges.length) {
              for (let i = 0; i < targetCell.edges.length; i++) {
                if (targetCell.edges[i].source && targetCell.edges[i].target && checkClosedCellWithSourceCell(targetCell.edges[i].source, targetCell.edges[i].target)) {
                  flag1 = true;
                }
              }
            }
            if (!flag1) {
              return 'inValid';
            }
          } else if (tagName === 'Try') {
            let flag1 = false;
            if (targetCell.edges && targetCell.edges.length) {
              for (let i = 0; i < targetCell.edges.length; i++) {
                if (targetCell.edges[i].source && targetCell.edges[i].target && targetCell.edges[i].source.value.tagName === 'Try' && (
                  targetCell.edges[i].target.value.tagName === 'Catch' || targetCell.edges[i].target.value.tagName === 'EndTry')) {
                  flag1 = true;
                }
              }
            }
            if (!flag1) {
              return 'inValid';
            }
          } else if (tagName === 'Catch') {
            let flag1 = false;
            if (targetCell.edges && targetCell.edges.length) {
              for (let i = 0; i < targetCell.edges.length; i++) {
                if (targetCell.edges[i].source.value.tagName === 'Catch' && targetCell.edges[i].target.value.tagName === 'EndTry') {
                  flag1 = true;
                }
              }
            }
            if (!flag1) {
              return 'inValid';
            }
          } else if (tagName === 'Process') {
            if (targetCell.edges && targetCell.edges.length === 1) {
              if (targetCell.edges[0].value.tagName === 'Connector') {
                return 'inValid';
              }
            }
          }
        } else {
          if (tagName === 'Connection') {
            if ((title.match(/^when\.png$/) || title.match('elseWhen')) && ((targetCell?.source?.value?.tagName != 'When' && targetCell?.target?.value?.tagName != 'EndCase') && (targetCell?.source?.value?.tagName != 'EndWhen' && targetCell?.target?.value?.tagName != 'ElseWhen'))) {
              return 'inValid';
            } else if (title.match('elseWhen') && (targetCell?.source?.value?.tagName === 'EndWhen' && ((targetCell?.target?.value?.tagName === 'ElseWhen') || targetCell?.target?.value?.tagName === 'When'))) {
              return 'inValid';
            } else if (!title.match('paste') && !title.match('when') && !title.match('elseWhen') && ((targetCell?.source?.value?.tagName === 'EndWhen' && targetCell?.target?.value?.tagName === 'EndCase') || (targetCell?.source?.value?.tagName === 'CaseWhen' && targetCell?.target?.value?.tagName === 'When') || (targetCell?.source?.value?.tagName === 'EndWhen' && targetCell?.target?.value?.tagName === 'ElseWhen') || (targetCell?.source?.value?.tagName === 'EndElse' && targetCell?.target?.value?.tagName === 'EndCase') || (targetCell?.source?.value?.tagName === 'EndWhen' && targetCell?.target?.value?.tagName === 'When'))) {
              return 'inValid';
            } else if ((title.match(/^when\.png$/) || title.match('elseWhen')) && (targetCell?.source?.value?.tagName === 'EndElse' && targetCell?.target?.value?.tagName === 'EndCase')) {
              return 'inValid';
            } else if ((title.match(/^when\.png$/) || title.match('elseWhen')) && (targetCell?.source?.value?.tagName != 'EndWhen' && targetCell?.target?.value?.tagName != 'When')) {
              return 'inValid';
            }
            if (checkClosedCellWithSourceCell(targetCell.source, targetCell.target)) {
              return 'return';
            }
          }
        }
      }
      return 'valid';
    }

    function getBranchLabel(cell): number {
      const branchs = graph.getOutgoingEdges(cell);
      let num = branchs.length;
      if (num === 1 && branchs[0].target.value.tagName === 'Join') {
        num = 0;
      } else {
        for (let i = 0; i < branchs.length; i++) {
          const displayLabel = branchs[i].getAttribute('displayLabel');
          if (displayLabel) {
            const arr = displayLabel.match(/\d+/);
            const count = (arr && arr.length > 0) ? arr[0] : 0;
            if (num < count) {
              num = count;
            }
          }
        }
      }

      return parseInt(num, 10);
    }

    function addInstructionToCell(cell, _dropTarget) {
      let displayLabel = '';
      const dropTargetName = _dropTarget.value.tagName;
      for (let i = 0; i < _dropTarget.edges.length; i++) {
        if (_dropTarget.edges[i].source && _dropTarget.edges[i].source.id === _dropTarget.id) {
          if (checkClosedCellWithSourceCell(_dropTarget, _dropTarget.edges[i].target)) {
            graph.foldCells(false, false, [_dropTarget], null, null);
          }
          break;
        }
      }
      if (dropTargetName === 'If') {
        let hasThen = false;
        let hasElse = false;

        const edges = graph.getOutgoingEdges(_dropTarget);
        for (let i = 0; i < edges.length; i++) {
          if (edges[i].target) {
            const targetValue = edges[i].target.value.tagName;
            const edgeAttributes = edges[i].value.attributes;

            if (targetValue !== 'EndIf') {
              if (edgeAttributes && edgeAttributes.length > 0) {
                const edgeLabel = edgeAttributes[0].value;
                if (edgeLabel === 'then') {
                  hasThen = true;
                } else if (edgeLabel === 'else') {
                  hasElse = true;
                }
              }
            } else {
              if (edges[i].target.edges) {
                for (let j = 0; j < edges[i].target.edges.length; j++) {
                  const childEdge = edges[i].target.edges[j];
                  const childAttributes = childEdge.value.attributes;

                  if (childEdge.edge && childAttributes && childAttributes.length > 0) {
                    const childEdgeLabel = childAttributes[0].value;
                    if (childEdgeLabel === 'else') {
                      hasElse = true;
                    } else if (childEdgeLabel === 'then') {
                      hasThen = true;
                    }
                  }
                }
              }
            }
          }
        }

        if (hasThen && !hasElse) {
          displayLabel = 'else';
        } else {
          displayLabel = 'then';
        }

      } else if (dropTargetName === 'Retry') {
        displayLabel = 'retry';
      } else if (dropTargetName === 'When') {
        displayLabel = 'when';
      } else if (dropTargetName === 'Cycle') {
        displayLabel = 'cycle';
      } else if (dropTargetName === 'ElseWhen') {
        displayLabel = 'elseWhen';
      } else if (dropTargetName === 'Lock') {
        displayLabel = 'lock';
      } else if (dropTargetName === 'StickySubagent') {
        displayLabel = 'stickySubagent';
      } else if (dropTargetName === 'Options') {
        displayLabel = 'options';
      } else if (dropTargetName === 'Segment') {
        displayLabel = 'segment';
        const directEdge = (_dropTarget.edges || []).find(
          (e: any) => e.source?.id === _dropTarget.id && e.target?.value?.tagName === 'EndSegment'
        );
        if (directEdge) {
          if (!self.nodeMap.has(_dropTarget.id)) {
            self.nodeMap.set(_dropTarget.id, directEdge.target.id);
          }
          graph.getModel().remove(directEdge);
        }
        const _segHasChildren = (_dropTarget.edges || []).some(
          (e: any) => e.source?.id === _dropTarget.id && e.target?.value?.tagName !== 'EndSegment'
        );
        if (_segHasChildren) {
          if (graph.isCellCollapsed(_dropTarget)) {
            graph.foldCells(false, false, [_dropTarget], null, null);
          }
          return;
        }
        // ===== END CASE 2b =====
      } else if (dropTargetName === 'AdmissionTime') {
        displayLabel = 'admissionTimes';
      } else if (dropTargetName === 'ConsumeNotices') {
        displayLabel = 'consumeNotices';
      } else if (dropTargetName === 'ForkList') {
        displayLabel = 'forkList';
      } else if (dropTargetName === 'Try') {
        displayLabel = 'try';
      } else if (dropTargetName === 'Catch') {
        displayLabel = 'catch';
      } else if (dropTargetName === 'Fork') {
        displayLabel = '$TYPE$' + 'branch' + (getBranchLabel(_dropTarget) + 1);
      } else if (dropTargetName === 'CaseWhen') {
        displayLabel = 'caseWhen';
      }

      let parent = cell.getParent() || graph.getDefaultParent();
      if (self.workflowService.isInstructionCollapsible(cell.value.tagName)) {
        let v1, v2, v3, _label;
        if (cell.value.tagName === 'Fork') {
          v1 = graph.insertVertex(parent, null, getCellNode('Join', 'join', cell.id), 0, 0, WorkflowService.SYMBOL_SIZE, WorkflowService.SYMBOL_SIZE, 'join');
          graph.insertEdge(parent, null, getConnectionNode(''), cell, v1);
        } else if (cell.value.tagName === 'CaseWhen') {
          v1 = graph.insertVertex(parent, null, getCellNode('EndCase', 'caseEnd', cell.id), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'caseWhen');
          v2 = graph.insertVertex(cell, null, getCellNode('When', 'when', cell.id), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'when');
          v3 = graph.insertVertex(cell, null, getCellNode('EndWhen', 'whenEnd', cell.id), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'when');
          graph.insertEdge(parent, null, getConnectionNode(''), cell, v1);
          graph.insertEdge(parent, null, getConnectionNode(''), cell, v2);
          graph.insertEdge(parent, null, getConnectionNode('endWhen'), v2, v3);
          graph.insertEdge(parent, null, getConnectionNode('endCase'), v3, v1);
        } else if (cell.value.tagName === 'If') {
          v1 = graph.insertVertex(parent, null, getCellNode('EndIf', 'ifEnd', cell.id), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'if');
          graph.insertEdge(parent, null, getConnectionNode(''), cell, v1);
        } else if (cell.value.tagName === 'When') {
          v1 = graph.insertVertex(parent, null, getCellNode('EndWhen', 'whenEnd', cell.id), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'when');
          graph.insertEdge(parent, null, getConnectionNode(''), cell, v1);
        } else if (cell.value.tagName === 'Retry') {
          v1 = graph.insertVertex(parent, null, getCellNode('EndRetry', 'retryEnd', cell.id), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'retry');
          graph.insertEdge(parent, null, getConnectionNode(''), cell, v1);
        } else if (cell.value.tagName === 'ForkList' || cell.value.tagName === 'Lock' || cell.value.tagName === 'StickySubagent' ||
          cell.value.tagName === 'Options' || cell.value.tagName === 'Segment' ||
          cell.value.tagName === 'AdmissionTime' || cell.value.tagName === 'ConsumeNotices') {
          v1 = createEndVertex(parent, cell.value.tagName, cell.id);
          graph.insertEdge(parent, null, getConnectionNode(''), cell, v1);
        } else if (cell.value.tagName === 'Cycle') {
          v1 = graph.insertVertex(parent, null, getCellNode('EndCycle', 'cycleEnd', cell.id), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'cycle');
          graph.insertEdge(parent, null, getConnectionNode(''), cell, v1);
        } else if (cell.value.tagName === 'ElseWhen') {
          v1 = graph.insertVertex(parent, null, getCellNode('EndElse', 'elseEnd', cell.id), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'elseWhen');
          graph.insertEdge(parent, null, getConnectionNode(''), cell, v1);
        } else if (cell.value.tagName === 'Try') {
          v2 = graph.insertVertex(cell, null, getCellNode('Catch', 'catch', cell.id), 0, 0, WorkflowService.CATCH_WIDTH, WorkflowService.CATCH_HEIGHT, 'dashRectangle');
          v1 = graph.insertVertex(parent, null, getCellNode('EndTry', 'tryEnd', cell.id), 0, 0, WorkflowService.DIAMOND_SIZE, WorkflowService.DIAMOND_SIZE, 'try');
          graph.insertEdge(parent, null, getConnectionNode('try'), cell, v2);
          graph.insertEdge(parent, null, getConnectionNode(''), cell, v1);
          graph.insertEdge(parent, null, getConnectionNode('endTry'), v2, v1);
        }
        if (self.workflowService.isInstructionCollapsible(dropTargetName) || dropTargetName === 'Catch') {
          _label = self.workflowService.getLabelName(dropTargetName);
          if (dropTargetName === 'Try') {
            for (let i = 0; i < _dropTarget.edges.length; i++) {
              if (_dropTarget.edges[i].source.id === _dropTarget.id) {
                if (_dropTarget.edges[i].target.value.tagName === 'EndTry') {
                  _label = 'endTry';
                }
                break;
              }
            }
          }
        }

        if (v1) {
          if (cell.id && v1.id) {
            self.nodeMap.set(cell.id, v1.id);
          }
          if (_label) {
            setTimeout(() => {
              for (let i = 0; i < v1.edges.length; i++) {
                if (v1.edges[i].target.id !== v1.id) {
                  changeLabelOfConnection(v1.edges[i], _label);
                  break;
                }
              }
            }, 0);
          }
        }
      }
      if (dropTargetName === 'Process') {
        parent = graph.getDefaultParent();
        let flag = false;
        for (let i = 0; i < _dropTarget.edges.length; i++) {
          if (_dropTarget.edges[i].source.id !== _dropTarget.id) {
            if (self.workflowService.isInstructionCollapsible(cell.value.tagName)) {
              for (let j = 0; j < cell.edges.length; j++) {
                if (cell.edges[j].target.id !== cell.id) {
                  if (self.workflowService.checkClosingCell(cell.edges[j].target.value.tagName)) {
                    if (flag) {
                      graph.insertEdge(parent, null, getConnectionNode(displayLabel), cell.edges[j].target, _dropTarget.edges[i].target);
                    } else {
                      graph.insertEdge(parent, null, getConnectionNode(displayLabel), _dropTarget.edges[i].source, cell.edges[j].source);
                    }
                    flag = true;
                    break;
                  }
                }
              }
            } else {
              graph.insertEdge(parent, null, getConnectionNode(displayLabel), _dropTarget.edges[i].source, cell);
            }
          } else {
            if (self.workflowService.isInstructionCollapsible(cell.value.tagName)) {
              for (let j = 0; j < cell.edges.length; j++) {
                if (cell.edges[j].target.id !== cell.id) {
                  if (self.workflowService.checkClosingCell(cell.edges[j].target.value.tagName)) {
                    graph.insertEdge(parent, null, getConnectionNode(displayLabel), cell.edges[j].target, _dropTarget.edges[i].target);
                    break;
                  }
                }
              }
            } else {
              graph.insertEdge(parent, null, getConnectionNode(displayLabel), cell, _dropTarget.edges[i].target);
            }
          }
        }
        // model.remove() on a vertex leaves its edges attached to a detached cell; they then
        // decode with a null terminal and break traversCells, so drop the replaced edges first.
        for (const e of (_dropTarget.edges || []).slice()) {
          graph.getModel().remove(e);
        }
        graph.getModel().remove(_dropTarget);
      } else {
        let checkLabel = '';
        if (dropTargetName === 'Fork') {
          displayLabel = '$TYPE$' + 'branch' + (getBranchLabel(_dropTarget) + 1);
          checkLabel = 'Join';
        } else if (dropTargetName === 'CaseWhen') {
          checkLabel = 'EndCase';
        } else if (dropTargetName === 'When') {
          checkLabel = 'EndWhen';
        } else if (dropTargetName === 'ElseWhen') {
          checkLabel = 'EndElse';
        } else if (dropTargetName === 'If') {
          checkLabel = 'EndIf';
        } else if (dropTargetName === 'Retry') {
          checkLabel = 'EndRetry';
        } else if (dropTargetName === 'Lock') {
          checkLabel = 'EndLock';
        } else if (dropTargetName === 'StickySubagent') {
          checkLabel = 'EndStickySubagent';
        } else if (dropTargetName === 'Options') {
          checkLabel = 'EndOptions';
        } else if (dropTargetName === 'Segment') {
          checkLabel = 'EndSegment';
        } else if (dropTargetName === 'AdmissionTime') {
          checkLabel = 'EndAdmissionTime';
        } else if (dropTargetName === 'ConsumeNotices') {
          checkLabel = 'EndConsumeNotices';
        } else if (dropTargetName === 'Cycle') {
          checkLabel = 'EndCycle';
        } else if (dropTargetName === 'ForkList') {
          checkLabel = 'EndForkList';
        } else if (dropTargetName === 'Try') {
          displayLabel = 'try';
          checkLabel = 'EndTry';
        } else if (dropTargetName === 'Catch') {
          displayLabel = 'catch';
          checkLabel = 'EndTry';
          graph.getModel().setStyle(_dropTarget, 'catch');
        }
        if (self.workflowService.isInstructionCollapsible(cell.value.tagName)) {
          let target1, target2;
          for (let i = 0; i < _dropTarget.edges.length; i++) {
            if (_dropTarget.edges[i].target.id !== _dropTarget.id) {
              if (_dropTarget.edges[i].target.value.tagName === checkLabel || _dropTarget.edges[i].target.value.tagName === 'Catch') {
                if (_dropTarget.edges[i].target.value.tagName !== 'Catch') {
                  self.nodeMap.set(_dropTarget.id, _dropTarget.edges[i].target.id);
                }
                target1 = _dropTarget.edges[i];
              }
              break;
            }
          }
          for (let i = 0; i < cell.edges.length; i++) {
            if (cell.edges[i].target.id !== cell.id) {
              if (self.workflowService.checkClosingCell(cell.edges[i].target.value.tagName)) {
                self.nodeMap.set(cell.id, cell.edges[i].target.id);
                target2 = cell.edges[i].target;
                break;
              }
            }
          }
          if (target1 && target2) {
            if (_dropTarget.value.tagName === 'Try') {
              let catchCell = null;
              const edgesToRemove = [];
              for (let k = 0; k < _dropTarget.edges.length; k++) {
                const _edge = _dropTarget.edges[k];
                if (_edge.source && _edge.source.id === _dropTarget.id && _edge.target) {
                  const tTag = _edge.target.value.tagName;
                  if (tTag === 'Catch') {
                    if (!catchCell) { catchCell = _edge.target; }
                    edgesToRemove.push(_edge);
                  } else if (tTag === 'EndTry') {
                    self.nodeMap.set(_dropTarget.id, _edge.target.id);
                    edgesToRemove.push(_edge);
                  }
                }
              }
              for (let k = 0; k < edgesToRemove.length; k++) { graph.getModel().remove(edgesToRemove[k]); }
              if (catchCell) {
                graph.insertEdge(parent, null, getConnectionNode(displayLabel), target2, catchCell);
              }
            } else {
              graph.insertEdge(parent, null, getConnectionNode(displayLabel), target2, target1.target);
              graph.getModel().remove(target1);
            }
          } else if (self.nodeMap.has(_dropTarget.id)) {
            const target = graph.getModel().getCell(self.nodeMap.get(_dropTarget.id));
            graph.insertEdge(parent, null, getConnectionNode(displayLabel), target2, target);
          }
        } else {
          if (dropTargetName === 'Try' && cell.value.tagName === 'Catch') {
            displayLabel = 'endTry';
            graph.getModel().setStyle(cell, 'dashRectangle');
          }
          let flag = false;
          if (_dropTarget.edges && _dropTarget.edges.length) {
            for (let i = 0; i < _dropTarget.edges.length; i++) {
              if (_dropTarget.edges[i].target.id !== _dropTarget.id) {
                if (_dropTarget.edges[i].target.value.tagName === checkLabel || _dropTarget.edges[i].target.value.tagName === 'Catch') {
                  flag = true;
                  if (!self.nodeMap.has(_dropTarget.id) && _dropTarget.value.tagName !== 'Catch') {
                    self.nodeMap.set(_dropTarget.id, _dropTarget.edges[i].target.id);
                  }

                  const attr = _dropTarget.edges[i].value.attributes;
                  if (attr && displayLabel !== 'catch' && !checkClosedCellWithSourceCell(_dropTarget, _dropTarget.edges[i].target)) {
                    for (let x = 0; x < attr.length; x++) {
                      if (attr[x].value && attr[x].name) {
                        displayLabel = attr[x].value;
                        break;
                      }
                    }
                  }

                  if (cell && _dropTarget.edges[i].target) {
                    graph.insertEdge(parent, null, getConnectionNode(displayLabel), cell, _dropTarget.edges[i].target);
                  }
                  graph.getModel().remove(_dropTarget.edges[i]);
                }
                break;
              }
            }
          }
          if (!flag && self.nodeMap.has(_dropTarget.id)) {
            const target = graph.getModel().getCell(self.nodeMap.get(_dropTarget.id));
            if (cell && target) {
              graph.insertEdge(parent, null, getConnectionNode(displayLabel), cell, target);
            }
          }
        }

        if (cell.edges) {
          for (let i = 0; i < cell.edges.length; i++) {
            if (cell.edges[i].target.value.tagName === checkLabel) {
              const _label = checkLabel === 'Join' ? 'join' : checkLabel === 'EndForkList' ? 'endForkList' : checkLabel === 'EndIf' ? 'endIf' : checkLabel === 'EndRetry'
                ? 'endRetry' : checkLabel === 'EndLock' ? 'endLock' : checkLabel === 'EndStickySubagent' ? 'endStickySubagent' : checkLabel === 'EndConsumeNotices' ? 'endConsumeNotices' : checkLabel === 'EndCycle' ? 'endCycle' : checkLabel === 'EndTry' ? 'endTry' : checkLabel === 'EndCase' ? 'endCase' : 'endWhen';
              if (!self.workflowService.isInstructionCollapsible(cell.value.tagName) && cell.value.tagName !== 'Catch') {
                cell.edges[i].value.attributes[0].nodeValue = _label;
                cell.edges[i].value.attributes[1].nodeValue = _label;
              }
            }
          }
        }
        if (cell && _dropTarget) {
          if (dropTargetName === 'Try' && cell.value.tagName === 'Catch') {
            const childVertices = graph.getChildVertices(_dropTarget);
            if (childVertices.length > 0) {
              const lastChildVertex = childVertices.length === 1 ? _dropTarget : childVertices[childVertices.length - 2];
              for (let j = 0; j < lastChildVertex.edges.length; j++) {
                if (lastChildVertex.edges[j].source.id === lastChildVertex.id) {
                  graph.getModel().remove(lastChildVertex.edges[j]);
                  break;
                }
              }
              graph.insertEdge(parent, null, getConnectionNode('try'), lastChildVertex, cell);

            } else {
              graph.insertEdge(parent, null, getConnectionNode('try'), _dropTarget, cell);
            }

            const targetId = _dropTarget.id;
            setTimeout(() => {
              graph.getModel().beginUpdate();
              try {
                const targetId2 = new mxCellAttributeChange(
                  cell, 'targetId', targetId);
                graph.getModel().execute(targetId2);
              } finally {
                graph.getModel().endUpdate();
              }
            }, 0);
          } else {
            graph.insertEdge(parent, null, getConnectionNode(displayLabel), _dropTarget, cell);
          }
        }
      }
      if (cell.value.tagName === 'Try' || cell.value.tagName === 'CaseWhen') {
        for (let j = 0; j < cell.edges.length; j++) {
          if (cell.edges[j].target.id !== cell.id) {
            if ((cell.edges[j].source.value.tagName === 'Try' && cell.edges[j].target.value.tagName === 'EndTry') || (cell.edges[j].source.value.tagName === 'CaseWhen' && cell.edges[j].target.value.tagName === 'EndCase')) {
              graph.getModel().remove(cell.edges[j]);
              break;
            }
          }
        }
      }
    }

    function dropOnObject(source, target, sourceIndex, targetIndex, isCatch) {

      if (source && source.instructions.length > 0) {
        const sourceObj = source.instructions[sourceIndex];
        const targetObj = target.instructions[targetIndex];
        let isDone = false;
        if (targetObj.TYPE === 'If') {
          if (!targetObj.then) {
            targetObj.then = {instructions: [sourceObj]};
            isDone = true;
          } else if (!targetObj.else) {
            targetObj.else = {instructions: [sourceObj]};
            isDone = true;
          }
          if (!isDone) {
            let title = '';
            let msg = '';
            self.translate.get('workflow.message.invalidTarget').subscribe(translatedValue => {
              title = translatedValue;
            });

            self.translate.get('workflow.message.ifInstructionValidationError').subscribe(translatedValue => {
              msg = translatedValue;
            });
            self.toasterService.error(msg, title + '!!');
          }
        } else if (targetObj.TYPE === 'Fork') {
          let branchId;
          if (!targetObj.branches) {
            targetObj.branches = [];
          } else if (targetObj.branches.length > 0) {
            targetObj.branches = targetObj.branches.filter(branch => {
              return (branch.instructions && branch.instructions.length > 0);
            });
          }
          branchId = 'branch' + (targetObj.branches.length + 1);
          targetObj.branches.push({id: branchId, instructions: [sourceObj]});
          isDone = true;
        } else if (self.workflowService.isOnlyInstruction(targetObj.TYPE)) {
          if (!targetObj.instructions) {
            targetObj.instructions = [];
          }
          targetObj.instructions.push(sourceObj);
          isDone = true;
        } else if (targetObj.TYPE === 'Try' && !isCatch) {
          if (!targetObj.instructions) {
            targetObj.instructions = [];
          }
          targetObj.instructions.push(sourceObj);
          isDone = true;
        } else if (isCatch) {
          if (!targetObj.catch.instructions) {
            targetObj.catch.instructions = [];
          }
          targetObj.catch.instructions.push(sourceObj);
          isDone = true;
        }
        if (isDone) {
          source.instructions.splice(sourceIndex, 1);
        }
      }
    }

    function dropAndAdd(instructions, dropId, targetId, object, obj) {
      for (let i = 0; i < instructions.length; i++) {
        if (instructions[i].id == dropId) {
          instructions.splice(i, 1);
          break;
        }
      }
      for (let k = 0; k < instructions.length; k++) {
        if (instructions[k].id == targetId) {
          instructions.splice(k, 0, object);
          obj.isMatch = true;
          break;
        }
      }
    }

    function checkParent(object1, object2): boolean {
      let flag = true;

      function recurviseCheck(json) {
        if (json.instructions) {
          for (let x = 0; x < json.instructions.length; x++) {
            if (json.instructions[x].id == object2.id) {
              flag = false;
              break;
            }
            if (json.instructions[x].instructions) {
              recurviseCheck(json.instructions[x]);
            }
            if (json.instructions[x].catch) {
              if (json.instructions[x].catch.instructions && json.instructions[x].catch.instructions.length > 0) {
                recurviseCheck(json.instructions[x].catch);
              }
            }
            if (json.instructions[x].then) {
              recurviseCheck(json.instructions[x].then);
            }
            if (json.instructions[x].else) {
              recurviseCheck(json.instructions[x].else);
            }
            if (json.instructions[x].branches) {
              for (let i = 0; i < json.instructions[x].branches.length; i++) {
                recurviseCheck(json.instructions[x].branches[i]);
              }
            }
          }
        }
      }

      recurviseCheck(object1);
      return flag;
    }

    /**
     * Function: Rearrange a cell to a different position in the workflow
     */
    function rearrangeCell(obj): void {
      let selectedImg = $('#toolbar').find('img.mxToolbarModeSelected').not('img:first-child');
      if (selectedImg && selectedImg[0]) {
        $(selectedImg[0]).removeClass('mxToolbarModeSelected')
      }
      const connection = obj.target;
      let droppedCells = obj.cells;
      if (droppedCells.length > 1 && connection.parent && (connection.parent.id == 1 || connection.parent.id == '1')) {
        droppedCells = droppedCells.reverse()
      }
      for (let i in droppedCells) {
        let proceed = true;

        if (connection.source === droppedCells[i].id || connection.target === droppedCells[i].id ||
          connection === droppedCells[i].id) {
        } else {
          let dropObject: any, targetObject: any, index = 0, targetIndex = 0, isCatch = false;
          const source = connection.source || connection;

          function getObject(json, cell): void {
            if (json.instructions) {
              for (let x = 0; x < json.instructions.length; x++) {
                if (dropObject && targetObject) {
                  break;
                }
                if (json.instructions[x].id == cell.id && cell.value.tagName != 'When' && cell.value.tagName != 'ElseWhen') {
                  dropObject = json;
                  index = x;
                }
                if (json.instructions[x].id == source) {
                  targetObject = json;
                  targetIndex = x;
                }
                if (json.instructions[x].instructions) {
                  getObject(json.instructions[x], cell);
                }
                if (json.instructions[x].catch) {
                  if (json.instructions[x].catch.id == source) {
                    targetObject = json;
                    targetIndex = x;
                    isCatch = true;
                  }
                  if (json.instructions[x].catch.instructions && json.instructions[x].catch.instructions.length > 0) {
                    getObject(json.instructions[x].catch, cell);
                  }
                }
                if (json.instructions[x].then) {
                  getObject(json.instructions[x].then, cell);
                }
                if (json.instructions[x].else) {
                  getObject(json.instructions[x].else, cell);
                }
                if (json.instructions[x].branches) {
                  for (let i = 0; i < json.instructions[x].branches.length; i++) {
                    getObject(json.instructions[x].branches[i], cell);
                  }
                }
              }
            }
          }

          getObject(self.workflow.configuration, droppedCells[i]);
          if (!targetObject && connection.source === 'start') {
            targetObject = self.workflow.configuration;
          }
          const booleanObj = {
            isMatch: false
          };
          if (targetObject && dropObject) {
            if (targetObject.instructions) {
              const sourceObj = dropObject.instructions[index];
              const targetObj = targetObject.instructions[targetIndex];
              if (!checkParent(sourceObj, targetObj)) {
                proceed = false;
              }

              if (!connection.source && !connection.target) {
                dropOnObject(dropObject, targetObject, index, targetIndex, isCatch);
                proceed = false;
              }

              if (proceed) {
                if (dropObject && dropObject.instructions) {
                  dropObject.instructions.splice(index, 1);
                }
                if ((connection.source === 'start')) {
                  targetObject.instructions.splice(0, 0, sourceObj);
                } else {
                  if (targetObject.instructions) {
                    for (let x = 0; x < targetObject.instructions.length; x++) {
                      if (targetObject.instructions[x].uuid == targetObj.uuid) {
                        targetIndex = x;
                        break;
                      }
                    }
                  }
                  if (obj.isOutside) {
                    targetObject.instructions.splice(targetIndex + 1, 0, sourceObj);
                  } else {
                    const isSameObj = connection.source === connection.target;
                    if (targetObj.TYPE === 'If') {
                      if (obj.type || isSameObj) {
                        if (!obj.type.match('else')) {
                          if (!targetObj.then || targetObj.then.instructions.length === 0) {
                            targetObj.then = {instructions: [sourceObj]};
                            booleanObj.isMatch = true;
                          } else {
                            dropAndAdd(targetObj.then.instructions, droppedCells[i].id, connection.target, sourceObj, booleanObj);
                          }
                        } else {
                          if (!targetObj.else || targetObj.else.instructions.length === 0) {
                            targetObj.else = {instructions: [sourceObj]};
                            booleanObj.isMatch = true;
                          } else {
                            dropAndAdd(targetObj.else.instructions, droppedCells[i].id, connection.target, sourceObj, booleanObj);
                          }
                        }
                      }
                    } else if (targetObj.TYPE === 'Fork') {
                      if (obj.type || isSameObj) {
                        if (!targetObj.branches || targetObj.branches.length === 0) {
                          targetObj.branches = [{id: 'branch1', instructions: [sourceObj]}];
                          booleanObj.isMatch = true;
                        } else if (targetObj.branches && targetObj.branches.length > 0) {
                          for (let j = 0; j < targetObj.branches.length; j++) {
                            dropAndAdd(targetObj.branches[j].instructions, droppedCells[i].id, connection.target, sourceObj, booleanObj);
                            if (booleanObj.isMatch) {
                              break;
                            }
                          }
                          for (let j = 0; j < targetObj.branches.length; j++) {
                            if (targetObj.branches[j].instructions.length === 0) {
                              targetObj.branches.splice(j, 1);
                              break;
                            }
                          }
                        }
                      }
                    } else if (self.workflowService.isOnlyInstruction(targetObj.TYPE)) {
                      if (obj.type || isSameObj) {
                        if (!targetObj.instructions || targetObj.instructions.length === 0) {
                          targetObj.instructions = [sourceObj];
                          booleanObj.isMatch = true;
                        } else if (targetObj.instructions && targetObj.instructions.length > 0) {
                          dropAndAdd(targetObj.instructions, droppedCells[i].id, connection.target, sourceObj, booleanObj);
                        }
                      }
                    } else if (targetObj.TYPE === 'Try') {
                      if (obj.type || isSameObj) {
                        if (isCatch) {
                          if (!targetObj.catch.instructions || targetObj.catch.instructions.length === 0) {
                            targetObj.catch.instructions = [sourceObj];
                            booleanObj.isMatch = true;
                          } else if (targetObj.catch.instructions && targetObj.catch.instructions.length > 0) {
                            dropAndAdd(targetObj.catch.instructions, droppedCells[i].id, connection.target, sourceObj, booleanObj);
                          }
                        } else {
                          if (!targetObj.instructions || targetObj.instructions.length === 0) {
                            targetObj.instructions = [sourceObj];
                            booleanObj.isMatch = true;
                          } else if (targetObj.instructions && targetObj.instructions.length > 0) {
                            dropAndAdd(targetObj.instructions, droppedCells[i].id, connection.target, sourceObj, booleanObj);
                          }
                        }
                      }
                    }
                    if (!booleanObj.isMatch) {
                      targetObject.instructions.splice(targetIndex + 1, 0, sourceObj);
                    }
                  }
                }
              }
            }

            if (proceed) {
              if (dropObject && dropObject.instructions && dropObject.instructions.length === 0) {
                delete dropObject.instructions;
              }
            }
          }
        }
      }
      setTimeout(() => {
        self.updateXMLJSON(true);
      }, 1)
    }

    if (callFun) {
      selectionChanged();
    }

    if (isNavigate) {
      customizedChangeEvent();
    }

  }

  private updateForkListOrStickySubagentJobs(data, isSticky, skip = false) {
    const actualVal = data.actualValue;
    const newVal = data.obj;
    const self = this;
    if ((actualVal.agentName == newVal.agentName && actualVal.agentName1 == newVal.agentName1 && actualVal.subagentClusterIdExpr == newVal.subagentClusterIdExpr) && !skip) {

    } else {
      if (newVal.agentName3) {
        return;
      }
      const uuid = data.cell.getAttribute('uuid');
      let obj = {
        data: {}
      };

      this.getObjectbyUuid(obj, uuid);
      let jobs = new Set();
      if (!isEmpty(obj.data)) {
        traverseInstructions(obj.data);

        function traverseInstructions(json) {
          if (json.instructions) {
            for (let x = 0; x < json.instructions.length; x++) {
              if (json.instructions[x].TYPE == 'Job') {
                jobs.add(json.instructions[x].jobName);
              }

              if (json.instructions[x].instructions) {
                traverseInstructions(json.instructions[x]);
              }
              if (json.instructions[x].catch) {
                if (json.instructions[x].catch.instructions && json.instructions[x].catch.instructions.length > 0) {
                  traverseInstructions(json.instructions[x].catch);
                }
              }
              if (json.instructions[x].then) {
                traverseInstructions(json.instructions[x].then);
              }
              if (json.instructions[x].else) {
                traverseInstructions(json.instructions[x].else);
              }
              if (json.instructions[x].branches) {
                for (let i = 0; i < json.instructions[x].branches.length; i++) {
                  traverseInstructions(json.instructions[x].branches[i]);
                }
              }
            }
          }
        }
      }

      if (jobs.size > 0) {
        self._updateForkListOrStickySubagentJobs(jobs, newVal, isSticky);
      }
    }
  }

  private getObjectbyUuid(obj, uuid, isJob = false) {
    function recursion(json): void {
      if (json.instructions) {
        for (let x = 0; x < json.instructions.length; x++) {
          if (isJob && (json.instructions[x].TYPE == 'ForkList' || json.instructions[x].TYPE == 'StickySubagent')) {
            if (!obj.list) {
              obj.list = [];
            }
            if (json.instructions[x].agentName) {
              obj.list.push(json.instructions[x]);
            }
          }

          if (json.instructions[x].uuid == uuid) {
            obj.data = json.instructions[x];
            break;
          }
          if (json.instructions[x].instructions) {
            recursion(json.instructions[x]);
          }
          if (json.instructions[x].catch) {
            if (json.instructions[x].catch.instructions && json.instructions[x].catch.instructions.length > 0) {
              recursion(json.instructions[x].catch);
            }
          }
          if (json.instructions[x].then) {
            recursion(json.instructions[x].then);
          }
          if (json.instructions[x].else) {
            recursion(json.instructions[x].else);
          }
          if (json.instructions[x].branches) {
            for (let i = 0; i < json.instructions[x].branches.length; i++) {
              recursion(json.instructions[x].branches[i]);
            }
          }
        }
      }
    }

    recursion(this.workflow.configuration);
  }

  private _updateForkListOrStickySubagentJobs(jobs, data, isSticky): void {
    for (let i in this.jobs) {
      if (this.jobs[i].name && jobs.has(this.jobs[i].name)) {
        if (this.jobs[i].value.withSubagentClusterIdExpr) {
          if (data.agentName1) {
            if (!isSticky) {
              this.jobs[i].value.subagentClusterIdExpr = '$js7ForkListSubagentId';
            }
            this.jobs[i].value.agentName = data.agentName1;
            this.jobs[i].value.subagentClusterId = data.agentName;
          }
        }
      }
    }
  }

  private getObject(mainJson, copyId): any {
    const self = this;
    let obj: any = {};

    function recursion(json): void {
      if (json.instructions) {
        for (let x = 0; x < json.instructions.length; x++) {
          if (json.instructions[x].uuid == copyId) {
            obj = self.coreService.clone(json.instructions[x]);
          }
          if (json.instructions[x].instructions) {
            recursion(json.instructions[x]);
          }
          if (json.instructions[x].catch) {
            if (json.instructions[x].catch.instructions && json.instructions[x].catch.instructions.length > 0) {
              recursion(json.instructions[x].catch);
            }
          }
          if (json.instructions[x].then) {
            recursion(json.instructions[x].then);
          }
          if (json.instructions[x].else) {
            recursion(json.instructions[x].else);
          }
          if (json.instructions[x].branches) {
            for (let i = 0; i < json.instructions[x].branches.length; i++) {
              recursion(json.instructions[x].branches[i]);
            }
          }
        }
      }
    }

    recursion(mainJson);
    return obj;
  }

  private cutOperation(): void {
    const copiedParamObjects = this.coreService.getConfigurationTab().copiedParamObjects;
    if (copiedParamObjects.operation === 'CUT' && this.selectedNode.job.jobName === copiedParamObjects.name && copiedParamObjects.data && copiedParamObjects.data.length > 0) {
      let obj;
      if (copiedParamObjects.type === 'arguments') {
        obj = this.selectedNode.job.executable;
      } else if (copiedParamObjects.type === 'jobArguments') {
        obj = this.selectedNode.job.executable;
      } else if (copiedParamObjects.type === 'env') {
        obj = this.selectedNode.job.executable;
      } else if (copiedParamObjects.type === 'nodeArguments') {
        obj = this.selectedNode.obj;
      } else {
        obj = this.selectedNode.job;
      }
      if (obj[copiedParamObjects.type === 'nodeArguments' ? 'defaultArguments' : copiedParamObjects.type] && obj[copiedParamObjects.type === 'nodeArguments' ? 'defaultArguments' : copiedParamObjects.type].length > 0) {
        obj[copiedParamObjects.type === 'nodeArguments' ? 'defaultArguments' : copiedParamObjects.type] = obj[copiedParamObjects.type === 'nodeArguments' ? 'defaultArguments' : copiedParamObjects.type] = obj[copiedParamObjects.type === 'nodeArguments' ? 'defaultArguments' : copiedParamObjects.type] = obj[copiedParamObjects.type === 'nodeArguments' ? 'defaultArguments' : copiedParamObjects.type].filter(item => {
          let flag = true;
          for (const i in copiedParamObjects.data) {
            if (copiedParamObjects.data[i]) {
              if (copiedParamObjects.data[i].name === item.name && copiedParamObjects.data[i].value === item.value) {
                flag = false;
                break;
              }
            }
          }
          return flag;
        });
      }
    }
  }

  private updateJobProperties(data): boolean {
    let job = this.coreService.clone(data.job);
    if (!job.executable) {
      return false;
    }
    job = this.workflowService.convertJobObject(job, false);
    this.selectedJob = job.jobName
    let flag = true;
    let isChange = true;
    for (let i = 0; i < this.jobs.length; i++) {
      if (this.jobs[i].name === job.jobName) {
        flag = false;
        delete job.jobName;
        this.workflowService.checkReturnCodes(this.jobs[i].value);
        if (!isEqual(JSON.stringify(job), JSON.stringify(this.jobs[i].value))) {
          this.jobs[i].value = job;
        } else {
          if (isEqual(JSON.stringify(data.newObj), JSON.stringify(data.actualValue))) {
            isChange = false;
          }
        }
      }
    }
    if (flag) {
      delete job.jobName;
      this.jobs.push({name: data.job.jobName, value: job});
    }
    return isChange;
  }

  private updateJobs(graph, isFirst): void {
    if (!graph) {
      return;
    }
    const model = graph.getModel();
    const tempJobs = [];
    if (model.cells) {
      for (const i in model.cells) {
        if (model.cells[i].value && model.cells[i].value.tagName === 'Job') {
          const name = model.cells[i].getAttribute('jobName');
          for (let j = 0; j < this.jobs.length; j++) {
            if (name === this.jobs[j].name) {
              tempJobs.push(this.jobs[j]);
              this.jobs.splice(j, 1);
              break;
            }
          }
        }
      }
    }

    this.jobs = tempJobs;

    if (isFirst) {
      const _temp = JSON.parse(this.workflow.actual);
      const jobs = this.coreService.keyValuePair(this.jobs);
      if (!isEmpty(jobs)) {
        _temp.jobs = jobs;
      }
      this.workflow.actual = JSON.stringify(_temp);
    } else {
      if (this.workflow.configuration.instructions && this.workflow.configuration.instructions.length === 0) {
        const data = this.coreService.clone(this.workflow.configuration);
        const valid = this.modifyJSON(data, true, false);
        this.saveJSON(valid ? data : 'false');
      } else {
        this.storeJSON();
      }
    }
  }

  private storeJSON(): void {
    setTimeout(() => {
      if (this.editor && this.editor.graph && !this.implicitSave) {
        this.noSave = true;
        this.xmlToJsonParser();
        if (this.workflow.configuration && this.workflow.configuration.instructions && this.workflow.configuration.instructions.length > 0) {
          this.editor.graph.setEnabled(true);
        } else {
          this.reloadDummyXml(this.editor.graph);
        }
        this.validateJSON();
        setTimeout(() => {
          this.noSave = false;
        }, 250);
      }
    }, 150);
  }

  private openSideBar(id): void {
    this.error = true;
    if (this.editor.graph && id) {
      this.dataService.reloadWorkflowError.next({error: this.error, msg: this.invalidMsg});
      this.editor.graph.setSelectionCells([this.editor.graph.getModel().getCell(id)]);
      this.initEditorConf(this.editor, false, true);
    }
  }

  private navToJob(mainJson, jobName): void {
    if (isEmpty(mainJson)) {
      return;
    }
    const self = this;


    function recursive(json): void {
      if (json.instructions) {
        for (let x = 0; x < json.instructions.length; x++) {
          if (json.instructions[x].TYPE === 'Job') {
            if (json.instructions[x].jobName === jobName) {
              self.openSideBar(json.instructions[x].id);
              break;
            }
          }

          if (json.instructions[x].TYPE === 'Fork') {
            if (json.instructions[x].branches) {
              json.instructions[x].branches = json.instructions[x].branches.filter((branch) => {
                branch.workflow = {
                  instructions: branch.instructions,
                  result: branch.result
                };
                delete branch.instructions;
                delete branch.result;
                return (branch.workflow.instructions && branch.workflow.instructions.length > 0);
              });
              for (let i = 0; i < json.instructions[x].branches.length; i++) {
                if (json.instructions[x].branches[i].workflow) {
                  recursive(json.instructions[x].branches[i].workflow);
                }
              }
            } else {
              json.instructions[x].branches = [];
            }
          }

          if (json.instructions[x].instructions) {
            recursive(json.instructions[x]);
          }

          if (json.instructions[x].catch) {
            if (json.instructions[x].catch.instructions && json.instructions[x].catch.instructions.length > 0) {
              recursive(json.instructions[x].catch);
            }
          }
          if (json.instructions[x].then && json.instructions[x].then.instructions) {
            recursive(json.instructions[x].then);
          }
          if (json.instructions[x].else) {
            if (json.instructions[x].else.instructions) {
              recursive(json.instructions[x].else);
            }
          }
        }
      }
    }

    recursive(mainJson);
  }

  private modifyJSON(mainJson, isValidate, isOpen): boolean {
    if (isEmpty(mainJson)) {
      return false;
    }
    let checkErr = false;
    let isJobExist = false;
    const self = this;
    let flag = true;
    const ids = new Map();
    const labels = new Map();

    function parseString(scheduleObj): object {
      if (scheduleObj && typeof scheduleObj === 'string') {
        try {
          scheduleObj = JSON.parse(scheduleObj);
          if (typeof scheduleObj === 'string') {
            scheduleObj = parseString(scheduleObj);
          }
        } catch (e) {
        }
      }
      return scheduleObj;
    }

    function recursive(json): void {
      if (json.instructions && (flag || !isValidate)) {
        for (let x = 0; x < json.instructions.length; x++) {
          delete json.instructions[x].path;
          delete json.instructions[x].versionId;
          if (json.instructions[x].TYPE === 'Job') {
            isJobExist = true;
            let _label = json.instructions[x].label;
            delete json.instructions[x].label;
            json.instructions[x].TYPE = 'Execute.Named';
            json.instructions[x].label = _label;
            flag = self.workflowService.validateFields(json.instructions[x], 'Node');
            if (!flag) {
              let msg = !json.instructions[x].label ? 'workflow.message.labelIsMissing' : 'inventory.message.nameIsNotValid';
              checkErr = true;
              self.translate.get(msg).subscribe(translatedValue => {
                self.invalidMsg = 'Job: ' + json.instructions[x].jobName + ' ' + translatedValue;
              });
            }
            if (flag) {
              if (labels.has(json.instructions[x].label)) {
                if (labels.get(json.instructions[x].label) !== json.instructions[x].id) {
                  flag = false;
                  self.invalidMsg = 'workflow.message.duplicateLabel';
                  checkErr = true;
                }
              }
              if (!labels.has(json.instructions[x].label)) {
                labels.set(json.instructions[x].label, json.instructions[x].id);
              }
            }
            if (!flag && isValidate) {
              if (isOpen) {
                self.openSideBar(json.instructions[x].id);
              }
              return;
            }

            if (flag && !ids.has(json.instructions[x].jobName)) {
              ids.set(json.instructions[x].jobName, json.instructions[x].id);
            }
          } else if (json.instructions[x].TYPE === 'If') {
            if ((!json.instructions[x].predicate || !json.instructions[x].then)) {
              flag = false;
              self.invalidMsg = !json.instructions[x].predicate ? 'workflow.message.predicateIsMissing' : 'workflow.message.invalidIfInstruction';
              checkErr = true;
              if (isOpen) {
                if (!json.instructions[x].predicate) {
                  self.openSideBar(json.instructions[x].id);
                } else {
                  let msg = '';
                  self.translate.get('workflow.message.invalidIfInstruction').subscribe(translatedValue => {
                    msg = translatedValue;
                  });
                  self.toasterService.error(msg);
                }
              }
              if (isValidate) {
                return;
              }
            } else {
              self.validatePredicate(json.instructions[x].predicate, json.instructions[x].id, isOpen);
            }
            if (json.instructions[x].then && json.instructions[x].then.instructions && json.instructions[x].then.instructions.length === 0) {
              delete json.instructions[x].then;
            }
            if (json.instructions[x].else && json.instructions[x].else.instructions && json.instructions[x].else.instructions.length === 0) {
              delete json.instructions[x].else;
            }
          } else if (json.instructions[x].TYPE === 'Try') {
            if ((!json.instructions[x].instructions || json.instructions[x].instructions.length === 0) && isValidate) {
              flag = false;
              checkErr = true;
              self.invalidMsg = 'workflow.message.invalidTryInstruction';
              return;
            }
          } else if (json.instructions[x].TYPE === 'Retry') {
            if (!(!json.instructions[x].id && !json.instructions[x].instructions)) {
              if ((!json.instructions[x].instructions || json.instructions[x].instructions.length === 0)) {
                flag = false;
                checkErr = true;
                self.invalidMsg = 'workflow.message.invalidRetryInstruction';
                if (isOpen) {
                  let msg = '';
                  self.translate.get('workflow.message.invalidRetryInstruction').subscribe(translatedValue => {
                    msg = translatedValue;
                  });
                  self.toasterService.error(msg);
                }
                if (isValidate) {
                  return;
                }
              }
            }
          } else if (json.instructions[x].TYPE === 'Cycle') {
            if (json.instructions[x].schedule && typeof json.instructions[x].schedule === 'string') {
              try {
                json.instructions[x].schedule = JSON.parse(json.instructions[x].schedule);
              } catch (e) {
              }
            }
            if (!(!json.instructions[x].id && !json.instructions[x].instructions)) {
              if ((!json.instructions[x].instructions || json.instructions[x].instructions.length === 0)) {
                flag = false;
                checkErr = true;
                self.invalidMsg = 'workflow.message.invalidCycleInstruction';
                if (isValidate) {
                  return;
                }
              } else if (!json.instructions[x].schedule || (!json.instructions[x].schedule.schemes)
                || (json.instructions[x].schedule.schemes.length === 0)) {
                flag = false;
                checkErr = true;
                self.invalidMsg = 'workflow.message.runtimeIsMissing';
                if (isOpen) {
                  self.openSideBar(json.instructions[x].id);
                }
                if (isValidate) {
                  return;
                }
              }
            }
          } else if (json.instructions[x].TYPE === 'ElseWhen') {
            if (!(!json.instructions[x].id && !json.instructions[x].instructions)) {
              if ((!json.instructions[x].instructions || json.instructions[x].instructions.length === 0)) {
                flag = false;
                checkErr = true;
                self.invalidMsg = 'workflow.message.invalidCycleInstruction';
                if (isValidate) {
                  return;
                }
              }
            }
          } else if (json.instructions[x].TYPE === 'Lock') {
            if (!json.instructions[x].id && !json.instructions[x].instructions && !json.instructions[x].demands) {

            } else {
              if (json.instructions[x].demands && typeof json.instructions[x].demands == 'string') {
                json.instructions[x].demands = JSON.parse(json.instructions[x].demands);
              }
              if ((!json.instructions[x].instructions || json.instructions[x].instructions.length === 0)) {
                flag = false;
                checkErr = true;
                self.invalidMsg = (!json.instructions[x].demands || json.instructions[x].demands.length === 0) ? 'workflow.message.lockNameIsMissing' : 'workflow.message.invalidLockInstruction';
                if (isOpen) {
                  if ((!json.instructions[x].demands || json.instructions[x].demands.length === 0)) {
                    self.openSideBar(json.instructions[x].id);
                  } else {
                    let msg = '';
                    self.translate.get('workflow.message.invalidLockInstruction').subscribe(translatedValue => {
                      msg = translatedValue;
                    });
                    self.toasterService.error(msg);
                  }
                }
                if (isValidate) {
                  return;
                }
              }
            }
          } else if (json.instructions[x].TYPE === 'ConsumeNotices') {
            if ((!json.instructions[x].instructions || json.instructions[x].instructions.length === 0)) {
              flag = self.workflowService.validateFields(json.instructions[x], 'ConsumeNotices');
              if (!flag) {
                checkErr = true;
                self.invalidMsg = 'workflow.message.invalidConsumeNoticeInstruction';
              }
              if (!flag && isValidate) {
                if (isOpen) {
                  self.openSideBar(json.instructions[x].id);
                }
                return;
              }
            }
          } else if (json.instructions[x].TYPE === 'ForkList') {
            if (!json.instructions[x].id && !json.instructions[x].instructions && !json.instructions[x].children) {

            } else {
              if ((!json.instructions[x].instructions || json.instructions[x].instructions.length === 0)) {
                flag = false;
                checkErr = true;
                self.invalidMsg = !json.instructions[x].children ? 'workflow.message.childrenIsMissing' : 'workflow.message.invalidForkListInstruction';
                if (isOpen) {
                  if (!json.instructions[x].children) {
                    self.openSideBar(json.instructions[x].id);
                  } else {
                    let msg = '';
                    self.translate.get('workflow.message.invalidForkListInstruction').subscribe(translatedValue => {
                      msg = translatedValue;
                    });
                    self.toasterService.error(msg);
                  }
                }
                if (isValidate) {
                  return;
                }
              }
            }
          } else if (json.instructions[x].TYPE === 'StickySubagent') {
            if (!json.instructions[x].id && !json.instructions[x].instructions && !json.instructions[x].agentName) {

            } else {
              if ((!json.instructions[x].instructions || json.instructions[x].instructions.length === 0)) {
                flag = false;
                checkErr = true;
                self.invalidMsg = !json.instructions[x].agentName ? 'workflow.message.agentIsMissing' : 'workflow.message.invalidStickySubagentInstruction';
                if (isOpen) {
                  if (!json.instructions[x].children) {
                    self.openSideBar(json.instructions[x].id);
                  } else {
                    let msg = '';
                    self.translate.get('workflow.message.invalidStickySubagentInstruction').subscribe(translatedValue => {
                      msg = translatedValue;
                    });
                    self.toasterService.error(msg);
                  }
                }
                if (isValidate) {
                  return;
                }
              }
            }
          } else if (json.instructions[x].TYPE === 'AddOrder') {
            flag = self.workflowService.validateFields(json.instructions[x], 'AddOrder');
            if (isEmpty(json.instructions[x].arguments)) {
              delete json.instructions[x].arguments;
            }
            if (!flag) {
              self.invalidMsg = !json.instructions[x].workflowName ? 'workflow.message.workflowNameIsNotValid' : '';
              checkErr = true;
            }
            if (!flag && isValidate) {
              if (isOpen) {
                self.openSideBar(json.instructions[x].id);
              }
              return;
            }
          } else if (json.instructions[x].TYPE === 'ExpectNotices') {
            flag = self.workflowService.validateFields(json.instructions[x], 'ExpectNotices');
            if (!flag) {
              checkErr = true;
              self.invalidMsg = 'workflow.message.invalidExpectNoticeInstruction';
            }
            if (!flag && isValidate) {
              if (isOpen) {
                self.openSideBar(json.instructions[x].id);
              }
              return;
            }
          } else if (json.instructions[x].TYPE === 'PostNotices') {
            flag = self.workflowService.validateFields(json.instructions[x], 'PostNotices');
            if (!flag) {
              checkErr = true;
              self.invalidMsg = 'workflow.message.invalidPostNoticeInstruction';
            }
            if (!flag && isValidate) {
              if (isOpen) {
                self.openSideBar(json.instructions[x].id);
              }
              return;
            }
          } else if (json.instructions[x].TYPE === 'Fork') {
            flag = self.workflowService.validateFields(json.instructions[x], 'Fork');
            if (!flag) {
              checkErr = true;
              self.invalidMsg = (!json.instructions[x].branches || json.instructions[x].branches.length < 2) ? 'workflow.message.invalidForkInstruction' : 'inventory.message.nameIsNotValid';
            }
            if (!flag && isValidate) {
              if (isOpen) {
                if (json.instructions[x].branches && json.instructions[x].branches.length > 0) {
                  self.openSideBar(json.instructions[x].id);
                } else {
                  let msg = '';
                  self.translate.get('workflow.message.invalidForkInstruction').subscribe(translatedValue => {
                    msg = translatedValue;
                  });
                  self.toasterService.error(msg);
                }
              }
              return;
            }
            if (json.instructions[x].branches) {
              const ids = [];
              let maxNum = 0;

              json.instructions[x].branches.forEach((branch) => {
                if (branch.id) {
                  const arr = branch.id.match(/[0-9]+$/);
                  if (arr && arr.length > 0) {
                    const num = parseInt(arr[0], 10);
                    if (typeof num == 'number' && !isNaN(num)) {
                      if (num > maxNum) {
                        maxNum = num;
                      }
                    }
                  }
                }
              });

              json.instructions[x].branches = json.instructions[x].branches.filter((branch) => {
                if (ids.indexOf(branch.id) == -1) {
                  ids.push(branch.id);
                } else {
                  const arr = branch.id.match(/[0-9]+$/);
                  if (arr && arr.length) {
                    const num = parseInt(arr[0], 10);
                    if (typeof num == 'number' && !isNaN(num)) {
                      branch.id = branch.id.substring(0, branch.id.indexOf(num)) + (maxNum + 1);
                    } else {
                      branch.id = branch.id + (maxNum + 1);
                    }
                    ids.push(branch.id);
                  }
                }
                const existingBranchWorkflow = branch.workflow;
                branch.workflow = {
                  instructions: branch.instructions ?? existingBranchWorkflow?.instructions,
                  result: branch.result ?? existingBranchWorkflow?.result
                };
                delete branch.instructions;
                delete branch.result;
                return (branch.workflow.instructions && branch.workflow.instructions.length > 0);
              });
              for (let i = 0; i < json.instructions[x].branches.length; i++) {
                if (json.instructions[x].branches[i].workflow) {
                  recursive(json.instructions[x].branches[i].workflow);
                }
              }
            } else {
              json.instructions[x].branches = [];
            }
          }


          json.instructions[x].id = undefined;
          json.instructions[x].uuid = undefined;
          json.instructions[x].isCollapsed = undefined;
          if (json.instructions[x].instructions) {
            recursive(json.instructions[x]);
          }
          if (json.instructions[x].TYPE === 'Try' && json.instructions[x].instructions && !json.instructions[x].try) {
            self.workflowService.convertTryInstruction(json.instructions[x]);
          }
          if (json.instructions[x].TYPE === 'Retry' && json.instructions[x].instructions && !json.instructions[x].try) {
            json.instructions[x].TYPE = 'Try';
            self.workflowService.convertRetryToTryCatch(json.instructions[x]);
          }
          if (json.instructions[x].TYPE === 'CaseWhen') {
            if (json.instructions[x].instructions) {
              self.workflowService.convertCases(json.instructions[x]);
            }

            flag = self.workflowService.validateFields(json.instructions[x], 'CaseWhen');
            if (!flag) {
              checkErr = true;
              self.invalidMsg = (!json.instructions[x].cases || json.instructions[x].cases.length < 2)
                ? 'workflow.message.invalidCaseInstruction'
                : 'inventory.message.nameIsNotValid';
            }
            if (!flag && isValidate) {
              if (isOpen) {
                if (json.instructions[x].cases && json.instructions[x].cases.length > 0) {
                  self.openSideBar(json.instructions[x].id);
                } else {
                  let msg = '';
                  self.translate.get('workflow.message.invalidCaseInstruction').subscribe(translatedValue => {
                    msg = translatedValue;
                  });
                  self.toasterService.error(msg);
                }
              }
              return;
            }

            delete json.instructions[x].isCollapsed;
            delete json.instructions[x].uuid;
            delete json.instructions[x].id;
          }
          if (json.instructions[x].TYPE === 'AddOrder') {
            const workflowName = clone(json.instructions[x].workflowName);
            const argu = clone(json.instructions[x].arguments);
            const startPosition = clone(json.instructions[x].startPosition);
            const blockPosition = clone(json.instructions[x].blockPosition);
            const remainWhenTerminated = clone(json.instructions[x].remainWhenTerminated);
            const forceJobAdmission = clone(json.instructions[x].forceJobAdmission);
            let endPositions = clone(json.instructions[x].endPositions);
            let tags = clone(json.instructions[x].tags);
            delete json.instructions[x].workflowName;
            delete json.instructions[x].arguments;
            delete json.instructions[x].remainWhenTerminated;
            delete json.instructions[x].startPosition;
            delete json.instructions[x].endPositions;
            delete json.instructions[x].blockPosition;
            delete json.instructions[x].forceJobAdmission;
            delete json.instructions[x].tags;
            if (endPositions && endPositions.length > 0) {
              let arr = [];
              endPositions.forEach((item) => {
                if (typeof item === 'string') {
                  arr.push(JSON.parse(item));
                } else {
                  arr.push((item));
                }
              });
              endPositions = arr;
            }
            if (typeof tags === 'string') {
              try {
                tags = JSON.parse(tags);
              } catch (error) {
                tags = tags.split(',').map(tag => tag.trim());
              }
            }

            if (!Array.isArray(tags)) {
              tags = [];
            }
            json.instructions[x].workflowName = workflowName;
            json.instructions[x].arguments = argu;
            json.instructions[x].remainWhenTerminated = remainWhenTerminated == true || remainWhenTerminated == 'true';
            json.instructions[x].startPosition = startPosition;
            json.instructions[x].endPositions = endPositions;
            json.instructions[x].blockPosition = blockPosition;
            json.instructions[x].forceJobAdmission = forceJobAdmission == true || forceJobAdmission == 'true';
            if (tags.length > 0) {
              json.instructions[x].tags = tags;
            }
          } else if (json.instructions[x].TYPE === 'Lock') {
            json.instructions[x].lockedWorkflow = {
              instructions: json.instructions[x].instructions
                ?? json.instructions[x].lockedWorkflow?.instructions
            };
            const demands = clone(json.instructions[x].demands);
            delete json.instructions[x].instructions;
            delete json.instructions[x].demands;
            json.instructions[x].demands = demands;
          } else if (json.instructions[x].TYPE === 'ConsumeNotices' || json.instructions[x].TYPE === 'StickySubagent') {
            json.instructions[x].subworkflow = {
              instructions: json.instructions[x].instructions
                ?? json.instructions[x].subworkflow?.instructions
            };
            if (json.instructions[x].TYPE === 'ConsumeNotices') {
              const whenNotAnnounced = clone(json.instructions[x].whenNotAnnounced);
              delete json.instructions[x].whenNotAnnounced;
              json.instructions[x].whenNotAnnounced = whenNotAnnounced;
            }
            delete json.instructions[x].instructions;
          } else if (json.instructions[x].TYPE === 'Options') {
            json.instructions[x].block = {
              instructions: json.instructions[x].instructions
                ?? json.instructions[x].block?.instructions
            };
            delete json.instructions[x].instructions;
          } else if (json.instructions[x].TYPE === 'Segment') {
            json.instructions[x].block = {
              instructions: json.instructions[x].instructions
                ?? json.instructions[x].block?.instructions
            };
            delete json.instructions[x].instructions;
          } else if (json.instructions[x].TYPE === 'AdmissionTime') {
            let admissionTimeSchemeObj = json.instructions[x].admissionTimeScheme ? clone(json.instructions[x].admissionTimeScheme) : null;
            const skipIfNoAdmissionForOrderDay = clone(json.instructions[x].skipIfNoAdmissionForOrderDay);

            if (admissionTimeSchemeObj && typeof admissionTimeSchemeObj === 'string') {
              admissionTimeSchemeObj = parseString(admissionTimeSchemeObj);
              json.instructions[x].admissionTimeScheme = admissionTimeSchemeObj;
            }

            json.instructions[x].block = {
              instructions: json.instructions[x].instructions
                ?? json.instructions[x].block?.instructions
            };
            delete json.instructions[x].instructions;
          } else if (json.instructions[x].TYPE === 'Cycle') {
            json.instructions[x].cycleWorkflow = {
              instructions: json.instructions[x].instructions
                ?? json.instructions[x].cycleWorkflow?.instructions
            };
            const onlyOnePeriod = clone(json.instructions[x].onlyOnePeriod);
            let scheduleObj = json.instructions[x].schedule ? clone(json.instructions[x].schedule) : null;
            delete json.instructions[x].instructions;
            delete json.instructions[x].schedule;
            delete json.instructions[x].onlyOnePeriod;
            scheduleObj = parseString(scheduleObj);
            if (scheduleObj && scheduleObj.schemes && scheduleObj.schemes.length > 0) {
              json.instructions[x].schedule = scheduleObj;
            }
            json.instructions[x].onlyOnePeriod = onlyOnePeriod;
          } else if (json.instructions[x].TYPE === 'ForkList') {
            const childrenObj = clone(json.instructions[x].children);
            const childToIdObj = clone(json.instructions[x].childToId);
            const agentNameObj = clone(json.instructions[x].agentName);
            const subagentClusterIdObj = clone(json.instructions[x].subagentClusterId);
            const subagentClusterIdExprObj = clone(json.instructions[x].subagentClusterIdExpr);
            const subagentIdVariableObj = clone(json.instructions[x].subagentIdVariable);
            let joinIfFailed = clone(json.instructions[x].joinIfFailed);
            let result = clone(json.instructions[x].result);
            joinIfFailed = joinIfFailed == 'true' || joinIfFailed === true;
            delete json.instructions[x].children;
            delete json.instructions[x].childToId;
            delete json.instructions[x].joinIfFailed;
            delete json.instructions[x].result;
            delete json.instructions[x].agentName;
            delete json.instructions[x].subagentClusterId;
            delete json.instructions[x].subagentClusterIdExpr;
            delete json.instructions[x].subagentIdVariable;
            if (childrenObj) {
              json.instructions[x].children = childrenObj;
              json.instructions[x].childToId = childToIdObj;
            } else {
              json.instructions[x].agentName = agentNameObj;
              json.instructions[x].subagentClusterId = subagentClusterIdObj;
              json.instructions[x].subagentClusterIdExpr = subagentClusterIdExprObj;
            }
            json.instructions[x].subagentIdVariable = subagentIdVariableObj;
            const existingForkListWorkflow = json.instructions[x].workflow;
            json.instructions[x].workflow = {
              instructions: json.instructions[x].instructions ?? existingForkListWorkflow?.instructions,
              result: result ?? existingForkListWorkflow?.result
            };
            json.instructions[x].joinIfFailed = joinIfFailed;
            delete json.instructions[x].instructions;
          } else if (json.instructions[x].TYPE === 'Fork') {
            const branchObj = clone(json.instructions[x].branches);
            let joinIfFailed = clone(json.instructions[x].joinIfFailed);
            joinIfFailed = joinIfFailed == 'true' || joinIfFailed === true;
            delete json.instructions[x].branches;
            delete json.instructions[x].joinIfFailed;
            json.instructions[x].branches = branchObj;
            json.instructions[x].joinIfFailed = joinIfFailed;
          } else if (json.instructions[x].TYPE === 'Fail') {
            if (json.instructions[x].uncatchable == 'false') {
              json.instructions[x].uncatchable = false;
            } else if (json.instructions[x].uncatchable == 'true') {
              json.instructions[x].uncatchable = true;
            }

            const message = clone(json.instructions[x].message);
            const outcome = clone(json.instructions[x].outcome);
            const uncatchable = clone(json.instructions[x].uncatchable);
            delete json.instructions[x].message;
            delete json.instructions[x].outcome;
            delete json.instructions[x].uncatchable;
            json.instructions[x].message = message;
            json.instructions[x].outcome = outcome;
            json.instructions[x].uncatchable = uncatchable;
          } else if (json.instructions[x].TYPE === 'Finish') {
            if (json.instructions[x].unsuccessful == 'false') {
              json.instructions[x].unsuccessful = false;
              delete json.instructions[x].message;
            } else if (json.instructions[x].unsuccessful == 'true' || json.instructions[x].unsuccessful == true) {
              json.instructions[x].unsuccessful = true;
            } else {
              delete json.instructions[x].message;
            }
          }
          if (json.instructions[x].catch) {
            json.instructions[x].catch.id = undefined;
            if (json.instructions[x].catch.instructions && json.instructions[x].catch.instructions.length > 0) {
              recursive(json.instructions[x].catch);
            }
          }
          if (json.instructions[x].then && json.instructions[x].then.instructions) {
            recursive(json.instructions[x].then);
          }
          if (json.instructions[x].else && json.instructions[x].TYPE != 'CaseWhen') {
            if (json.instructions[x].else.instructions) {
              recursive(json.instructions[x].else);
            } else {
              delete json.instructions[x].else;
            }
          }
          if (json.instructions[x].TYPE !== 'Execute.Named' && json.instructions[x].TYPE !== 'Try') {
            if (json.instructions[x].label) {
              const label = clone(json.instructions[x].label);
              delete json.instructions[x].label;
              json.instructions[x].label = label;
            }
          }
        }
      }
    }

    recursive(mainJson);
    if (!this.error || !isValidate) {
      if (isJobExist) {
        if (this.jobs.length === 0) {
          checkErr = true;
        } else {
          for (let n = 0; n < this.jobs.length; n++) {
            flag = self.workflowService.validateFields(this.jobs[n].value, 'Job');
            if (!flag) {
              checkErr = true;
              if (!this.invalidMsg) {
                if (this.jobs[n].value.executable) {
                  if ((this.jobs[n].value.executable.TYPE === 'ShellScriptExecutable' || this.jobs[n].value.executable.internalType === 'JavaScript_Graal' || this.jobs[n].value.executable.internalType === 'Python_Graal')
                    && !this.jobs[n].value.executable.script) {
                    this.invalidMsg = 'workflow.message.scriptIsMissing';
                  } else if (this.jobs[n].value.executable.TYPE === 'InternalExecutable' && this.jobs[n].value.executable.internalType !== 'JavaScript_Graal' && this.jobs[n].value.executable.internalType !== 'Python_Graal' && !this.jobs[n].value.executable.className) {
                    this.invalidMsg = 'workflow.message.classNameIsMissing';
                  } else if (!this.jobs[n].value.agentName) {
                    this.invalidMsg = 'workflow.message.agentIsMissing';
                  } else if (this.jobs[n].value.executable && this.jobs[n].value.executable.login &&
                    this.jobs[n].value.executable.login.withUserProfile && !this.jobs[n].value.executable.login.credentialKey) {
                    this.invalidMsg = 'inventory.message.credentialKeyIsMissing';
                  }
                }
              }
            }


            if (/[$.]jobs\[/gm.test(self.invalidMsg)) {
              let reg = "$.jobs\['" + self.jobs[n].name + "']";
              if (self.invalidMsg.indexOf(reg) > -1) {
                flag = false;
                checkErr = true;
              }
            }
            if (!flag && isValidate) {
              if (isOpen) {
                self.openSideBar(ids.get(self.jobs[n].name));
              }
              break;
            }
          }
        }
      }
    }
    if (mainJson.instructions && (!this.error || !isValidate)) {
      delete mainJson.id;
      mainJson.jobs = this.coreService.keyValuePair(this.jobs);
    }
    if (this.error || checkErr) {
      flag = false;
    }
    if (isEmpty(mainJson.jobs)) {
      delete mainJson.jobs;
    }
    return flag;
  }

  private validateByURL(json): void {
    const obj = clone(json);
    this.coreService.post('inventory/' + this.objectType + '/validate', obj).subscribe((res: any) => {
      if (res.invalidMsg) {
        this.invalidMsg = res.invalidMsg;
        if (res.invalidMsg.match('lockName: is missing but it is required')) {
          this.invalidMsg = 'workflow.message.lockNameIsMissing';
        }
      }
      this.workflow.valid = res.valid;
      if (this.workflow.path === this.data.path) {
        if (this.data.valid !== res.valid) {
          const data = JSON.parse(this.workflow.actual);
          this.storeData(data, true);
        }
        this.data.valid = res.valid;
      }
      this.ref.markForCheck();
    });
  }

  private validatePredicate(predicate, id, isOpen): void {
    if (isOpen) {
      this.coreService.post('inventory/validate/predicate', predicate).subscribe((res: any) => {
        if (res.invalidMsg) {
          this.invalidMsg = res.invalidMsg;
          this.workflow.valid = false;
          if (this.workflow.path === this.data.path) {
            this.data.valid = false;
          }
          this.openSideBar(id);
        }
      });
    }
  }

  private checkJobInstruction(data): any {
    for (const prop in data.jobs) {
      if (data.jobs[prop] && data.jobs[prop].executable) {
        if (data.jobs[prop].executable.env && isArray(data.jobs[prop].executable.env)) {
          data.jobs[prop].executable.env.forEach((env) => {
            this.coreService.storeExpressionRow(env, 'E');
          });
          if (data.jobs[prop].executable.env && data.jobs[prop].executable.env.length > 0) {
            this.coreService.convertArrayToObject(data.jobs[prop].executable, 'env', true);
          } else {
            delete data.jobs[prop].executable.env;
          }
        }
      }
    }
  }

  private normalizeActualJSON(jsonStr: string): any {
    const obj = JSON.parse(jsonStr);
    const strip = (instructions: any[]): void => {
      if (!Array.isArray(instructions)) { return; }
      for (const inst of instructions) {
        delete inst.uuid;
        delete inst.id;
        delete inst.isCollapsed;
        if (inst.instructions) { strip(inst.instructions); }
        if (inst.block?.instructions) { strip(inst.block.instructions); }
        if (inst.try?.instructions) { strip(inst.try.instructions); }
        if (inst.catch?.instructions) { strip(inst.catch.instructions); }
        if (inst.cycleWorkflow?.instructions) { strip(inst.cycleWorkflow.instructions); }
        if (inst.branches) {
          for (const b of inst.branches) {
            strip(b.workflow?.instructions || b.instructions || []);
          }
        }
        if (inst.cases) {
          for (const c of inst.cases) { strip(c.instructions || []); }
        }
      }
    };
    if (obj.instructions) { strip(obj.instructions); }
    return obj;
  }

  private saveJSON(noValidate): void {

    if (this.selectedNode) {
      if (noValidate === 'false' || noValidate === false) {
        this.initEditorConf(this.editor, false, true);
      }
      if (!this.implicitSave) {
        this.xmlToJsonParser();
      }
    } else if (this.selectedNode === undefined) {
      return;
    }
    let data;
    if (!noValidate || noValidate === 'false') {
      data = this.coreService.clone(this.workflow.configuration);
      this.modifyJSON(data, false, false);
    } else {
      data = noValidate;
    }
    this.checkJobInstruction(data);

    const instructionsChanged = !isEqual(
      this.normalizeActualJSON(this.workflow.actual),
      JSON.parse(JSON.stringify(data))
    );
    const orderPrepChanged = !isEqual(
      JSON.stringify(this.lastSavedOrderPreparation),
      JSON.stringify(this.orderPreparation || {})
    );
    if (this.workflow.path && (instructionsChanged || orderPrepChanged)) {
      if (this.isStore) {
        this._storeQueued = true;
      } else {
        this.isStore = true;
        this.storeData(data);
      }
    }
  }

  // Runs the store that was requested while the previous inventory/store was in flight.
  private flushQueuedStore(): void {
    if (this._storeQueued && !this.isStore) {
      this._storeQueued = false;
      const data = this.coreService.clone(this.workflow.configuration);
      this.modifyJSON(data, false, false);
      this.isStore = true;
      this.storeData(data);
    }
  }

  updateOtherProperties(type): void {
    let flag = false;
    if (type === 'title') {
      if (!this.title) {
        this.title = '';
      }
      if (!this.extraConfiguration.title) {
        this.extraConfiguration.title = '';
      }
      if (this.title !== this.extraConfiguration.title) {
        this.title = this.extraConfiguration.title;
        flag = true;
      }
    } else if (type === 'timeZone') {
      if (!this.timeZone) {
        this.timeZone = '';
      }
      if (!this.extraConfiguration.timeZone) {
        this.extraConfiguration.timeZone = '';
      }
      if (this.timeZone !== this.extraConfiguration.timeZone) {
        this.timeZone = this.extraConfiguration.timeZone;
        flag = true;
      }
    } else if (type === 'dayOffset') {
      if (this.dayOffset !== this.extraConfiguration.dayOffset) {
        this.dayOffset = this.extraConfiguration.dayOffset;
        flag = true;
      }
    } else if (type === 'documentation') {
      if (this.documentationName !== this.extraConfiguration.documentationName) {
        this.documentationName = this.extraConfiguration.documentationName;
        flag = true;
      }
    } else if (type === 'jobResourceNames') {
      if (!isEqual(JSON.stringify(this.extraConfiguration.jobResourceNames), JSON.stringify(this.jobResourceNames))) {
        this.jobResourceNames = this.coreService.clone(this.extraConfiguration.jobResourceNames);
        flag = true;
      }
    } else if (type === 'variable' || type == 'allowUndeclared' || type === 'childvariable') {
      // JOC-2364: 'childvariable' (sort / drag of List and Map child variables) uses the same conversion as 'variable'
      const variableDeclarations = {parameters: [], allowUndeclared: this.variableDeclarations.allowUndeclared};
      let temp = this.coreService.clone(this.variableDeclarations.parameters);
      variableDeclarations.parameters = temp.filter((value) => {
        const stored = this.storedVariableValues[value.name] || {};
        delete value.value.invalid;
        if (value.value.display !== true) {
          delete value.value.display;
        }
        if (value.value.type === 'List' || value.value.type === 'Final' || value.value.type === 'Map') {
          delete value.value.default;
        } else if (value.value.type !== 'String') {
          delete value.value.facet;
          delete value.value.message;
        }
        if (!value.value.default && value.value.default !== false && value.value.default !== 0) {
          delete value.value.default;
        }
        if (value.value.type === 'List' || value.value.type === 'Map') {
          delete value.value.final;
          if (value.value.listParameters.length > 0) {
            value.value.listParameters.forEach(val => {
              if (val.value.type === 'Number' && val.value.default === '') {
                delete val.value.default;
              }
            })
          }
          value.value.listParameters = this.coreService.keyValuePair(value.value.listParameters);
        } else {
          if (value.value.type !== 'Final') {
            delete value.value.final;
          } else if (value.value.final !== undefined) {
            value.value.final = this.coreService.toStoredValue(value.value.final, 'V', stored.final);
          }
          if (value.value.type === 'String' && value.value.default !== undefined) {
            value.value.default = this.coreService.toStoredValue(value.value.default, 'V', stored.default);
          }
        }
        if (value.value.list) {
          value.value.list = value.value.list.map((obj, i) =>
            this.coreService.toStoredValue(obj.name, 'V', stored.list ? stored.list[i] : undefined));
        }
        if (value.value.type == 'Final') {
          delete value.value.type;
        }
        return !!value.name;
      });
      variableDeclarations.parameters = this.coreService.keyValuePair(variableDeclarations.parameters);
      if (variableDeclarations.parameters && isEmpty(variableDeclarations.parameters)) {
        delete variableDeclarations.parameters;
      }
      if (!isEqual(JSON.stringify(this.orderPreparation), JSON.stringify(variableDeclarations)) || type == 'allowUndeclared') {
        this.orderPreparation = variableDeclarations;
        flag = true;
      }
    }
    if (flag) {
      const data = JSON.parse(this.workflow.actual);
      this.storeData(data);
    }
  }

  private extendJsonObj(data): any {
    let newObj: any = {};
    newObj = extend(newObj, data);

    if (this.orderPreparation) {
      newObj.orderPreparation = this.orderPreparation;
    }
    if (this.jobResourceNames) {
      newObj.jobResourceNames = this.jobResourceNames;
    }
    if (this.title) {
      newObj.title = this.title;
    }
    if (this.timeZone) {
      newObj.timeZone = this.timeZone;
    }
    if (this.dayOffset) {
      newObj.dayOffset = this.dayOffset;
    }
    if (this.documentationName) {
      newObj.documentationName = this.documentationName;
    }
    return newObj;
  }

  private clearClipboard(): void {
    if (this.cutCell.length > 0) {
      this.cutCell.forEach(cell => {
        this.workflowService.changeCellStyle(this.editor.graph, cell, false);
      })
    }
    this.cutCell = [];
    $('#toolbar').find('img').each(function (index) {
      if (index === 24) {
        $(this).addClass('disable-link');
      }
    });
  }

  private storeData(data, onlyStore = false): void {

    if (this.isTrash || !this.workflow || !this.workflow.path || !this.permission.joc.inventory.manage) {
      return;
    }
    if (this.cutCell.length > 0) {
      this.clearClipboard();
    }
    const newObj = this.extendJsonObj(data);
    const hasOrderPrepChanged = !isEqual(
      JSON.stringify(this.lastSavedOrderPreparation),
      JSON.stringify(newObj.orderPreparation)
    );

    if (
      this.data.deployed &&
      !this.impactShown &&
      this.isReferencedBy.schedules &&
      hasOrderPrepChanged
    ) {
      this.changeImpact();
    }
    if (!onlyStore) {
      // past is newest-first: drop the oldest step
      if (this.history.past.length === 20) {
        this.history.past.pop();
      }
      if (this.history.type === 'new') {
        this.history = {
          past: this.history.present ? [this.history.present, ...this.history.past] : this.history.past,
          present: JSON.stringify(newObj),
          future: [],
          type: 'new'
        };
      } else {
        this.history.type = 'new';
      }
    }
    if (!this.workflow.path) {
      return;
    }
    if (newObj.orderPreparation.parameters) {
      Object.entries(newObj.orderPreparation.parameters).map(([k, v]) => {
        const val: any = v;
        if (val.type === 'List' || val.type === 'Map') {
          if (val.listParameters) {
            const result = Object.entries(val.listParameters).map(([k1, v1]) => {
              const val1: any = v1;
              if (k1) {
                const obj = {
                  name: k1,
                  value: {
                    type: val1.type,
                    default: val1.default
                  }
                };
                return obj;
              } else {
                return null; // Return null for empty keys
              }
            }).filter(item => item !== null); // Filter out the null values
            val.listParameters = this.coreService.keyValuePair(result);
          }
          if (!Object.keys(val.listParameters).length) {
            delete newObj.orderPreparation.parameters[k]
          }
        }
      })
    }
    const request: any = {
      configuration: newObj,
      path: this.workflow.path,
      valid: this.workflow.valid,
      objectType: this.objectType
    };

    if (sessionStorage['$SOS$FORCELOGING'] === 'true') {
      this.translate.get('auditLog.message.defaultAuditLog').subscribe(translatedValue => {
        request.auditLog = {comment: translatedValue};
      });
    }
    this.coreService.post('inventory/store', request).subscribe({
      next: (res: any) => {
        this.isStore = false;
        if (res.path === this.workflow.path) {
          this._pendingStoreFailure = false;
          this.isLocalChange = res.path;
          this.lastModified = res.configurationDate;
          this.workflow.actual = JSON.stringify(data);
          this.workflow.deployed = false;
          this.workflow.valid = res.valid;
          this.data.valid = res.valid;
          this.data.deployed = false;
          if (res.invalidMsg) {
            this.invalidMsg = res.invalidMsg;
          }
          if (!res.valid) {
            const data = this.coreService.clone(this.workflow.configuration);
            this.modifyJSON(data, true, false);
          }
          this.ref.markForCheck();
        }
        this.lastSavedOrderPreparation = this.coreService.clone(newObj.orderPreparation);
        this.flushQueuedStore();
      }, error: (err: any) => {
        if (request.objectType === 'WORKFLOW') {
          if (err.error.error.message.match('com.sos.inventory.model.instruction.CaseWhen') || err.error.error.message.match('Could not resolve type id \'When\' as a subtyp') || err.error.error.message.match('Could not resolve type id \'ElseWhen\' as a subtype of') || err.error.error.message.match('java.util.ArrayList[0]->com.sos.inventory.model.instruction.When["then"]')) {
            this.workflow.configuration = JSON.parse(this.workflow.actual)
            this.updateXMLJSON(false);

          }
        }
        this.isStore = false
        if (request.path === this.workflow.path && err?.error?.error?.code !== 'JOC-419') {
          this._pendingStoreFailure = true;
        }
        this.flushQueuedStore();
      }
    });
  }

  private storeJobTags(path = null, copyObject = null, isWorkflow = false): void {
    const request: any = {};
    if (path && copyObject) {
      request.path = path;
      if (isWorkflow) {
        request.jobs = copyObject;
      } else {
        request.jobs = [{
          jobName: copyObject.jobName,
          jobTags: copyObject.jobTags
        }];
      }
    } else {
      request.path = this.workflow.path;
      request.jobs = [{
        jobName: this.selectedJob,
        jobTags: this.jobTags
      }];
    }
    if (sessionStorage['$SOS$FORCELOGING'] === 'true') {
      this.translate.get('auditLog.message.defaultAuditLog').subscribe(translatedValue => {
        request.auditLog = {comment: translatedValue};
      });
    }
    this.coreService.post('inventory/workflow/tags/job/store', request).subscribe({
      next: (res: any) => {
      },
      error: (err: any) => {
      }
    });
  }

  private storeCopiedWorkflowTags(path = null, copyObject = null, isWorkflow = false): void {

    const request: any = {};
    request.path = path;
    request.tags = copyObject;
    if (sessionStorage['$SOS$FORCELOGING'] === 'true') {
      this.translate.get('auditLog.message.defaultAuditLog').subscribe(translatedValue => {
        request.auditLog = {comment: translatedValue};
      });
    }
    this.coreService.post('inventory/workflow/tags/store', request).subscribe({
      next: (res: any) => {
      },
      error: (err: any) => {
      }
    });
  }

  findAndReplace(): void {
    const modal = this.modal.create({
      nzTitle: undefined,
      nzContent: FindAndReplaceComponent,
      nzData: {
        agents: this.inventoryService.agentList,
        preferences: this.preferences
      },
      nzFooter: null,
      nzAutofocus: null,
      nzClosable: false,
      nzMaskClosable: false
    });
    modal.afterClose.subscribe(result => {
      if (result) {
        this.jobs.forEach((job) => {
          if ((result.finds.length === 0 && !job.value.agentName) || (result.finds.length > 0 && result.finds[0] === '*')) {
            if (result.agentName) {
              job.value.agentName = result.agentName;
              job.value.subagentClusterId = result.replace;
            } else {
              job.value.agentName = result.replace;
              delete job.value.subagentClusterId;
            }
          } else if (result.finds.length > 0 && job.value.agentName) {
            for (const i in result.finds) {
              if (result.finds[i]) {
                if ((result.finds[i].toLowerCase() === job.value.agentName.toLowerCase())
                  || (job.value.subagentClusterId && result.finds[i].toLowerCase() === job.value.subagentClusterId.toLowerCase())) {
                  if (result.agentName) {
                    job.value.agentName = result.agentName;
                    job.value.subagentClusterId = result.replace;
                  } else {
                    job.value.agentName = result.replace;
                    delete job.value.subagentClusterId;
                  }
                  break;
                }
              }
            }
          }
        });
        const data = this.coreService.clone(this.workflow.configuration);
        this.modifyJSON(data, false, false);
        if (!isEqual(this.workflow.actual, JSON.stringify(data))) {
          this.isStore = true;
          this.storeData(data);
        }
      }
    });
  }

  private fetchWorkflowTags(path, cb?): void {
    this.tags = [];
    this.coreService.post('inventory/workflow/tags', {path}).subscribe((res) => {
      this.tags = res.tags;
      if (cb) {
        cb();
      }
      this.ref.markForCheck();
    });
  }

  addTags(): void {
    this.dataService.reloadTree.next({addTag: this.data, isWorkflowTag: true});
  }

  expandCollapseVariable(): void {
    this.isExpandVariable = !this.isExpandVariable;
  }

  expandCollapseReferences(): void {
    this.isExpandReference = !this.isExpandReference;
  }

  expandCollapseTags(): void {
    this.isExpandTag = !this.isExpandTag;
  }

  /**
   * Function to auto expand the variable section
   */
  private autoExpandVariable(key): void {
    if (this.workflowService.expandedProperties.has(key)) {
      let data = this.workflowService.expandedProperties.get(key)
      this.isExpandVariable = data.isExpandVariable;
      this.isExpandReference = data.isExpandReference;
      this.isExpandReference = data.isExpandReference;
    } else {
      let len = 0;
      let len2 = 0;
      this.isExpandVariable = true;
      this.isExpandReference = true;
      this.isExpandReference = true;
      this.variableDeclarations.parameters.forEach((variable) => {
        len += 1;
        if (variable.value.type == 'List') {
          len2 += variable.value.listParameters.length;
          len2 = len2 + 1;
        }
      });

      if (len > 0) {
        let ht = $('#property-panel').height();
        ht = ht - 320;
        let sum = 0;
        if (this.tags.length > 0) {
          sum = sum + (this.tags.length * 16)
        }

        if (this.isReferencedBy?.fileOrderSources || this.isReferencedBy?.schedules || this.isReferencedBy?.workflows) {
          sum = sum + 22;
          if (this.isReferencedBy.fileOrderSources) {
            sum = sum + (this.isReferencedBy.fileOrderSources * 12);
          }
          if (this.isReferencedBy.schedules) {
            sum = sum + (this.isReferencedBy.schedules * 12);
          }
          if (this.isReferencedBy.workflows) {
            sum = sum + (this.isReferencedBy.workflows * 12);
          }
        }
        ht = ht - sum;
        if (ht < ((len + len2) * 30) + sum) {
          this.variableDeclarations.parameters.forEach((variable) => {
            variable.isCollapse = true;
          });
        }
        if (ht < ((len + 1) * 30)) {
          this.isExpandVariable = false;
        }
      }
      if (this.tags.length > 5 && !this.isExpandVariable && !this.isExpandReference) {
        this.isExpandTag = false;
      }
      this.workflowService.expandedProperties.set(key, {
        isExpandVariable: this.isExpandVariable,
        isExpandReference: this.isExpandReference,
        isExpandTag: this.isExpandTag
      });
    }
  }

  encryptValue(currentVariable, actualVariable, typeArg) {
    let selectedAgent = [];
    const argu = currentVariable;
    const type = typeArg;
    const modal = this.modal.create({
      nzTitle: undefined,
      nzContent: EncryptArgumentModalComponent,
      nzAutofocus: null,
      nzData: {
        argu,
        selectedAgent,
        type,
        controllerId: this.schedulerId
      },
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: false
    });
    modal.afterClose.subscribe(result => {
      if (result) {
        if (actualVariable.value.type !== 'List' && actualVariable.value.type !== 'Map') {
          for (let val in this.orderPreparation.parameters) {
            if (val === actualVariable.name) {
              this.orderPreparation.parameters[val] = result.value;
            }
          }
        } else {
          actualVariable.value.listParameters.forEach(element => {
            if (element.name === currentVariable.name) {
              for (let val in this.orderPreparation.parameters) {
                if (val === actualVariable.name) {
                  for (let param in this.orderPreparation.parameters[val].listParameters) {
                    if (param === currentVariable.name) {
                      this.orderPreparation.parameters[val].listParameters[param] = result.value
                    }
                  }
                }
              }
            }
          });
        }
        this.workflow.configuration.orderPreparation = this.orderPreparation;
        this.updateOrderPreparation();
        const data = this.coreService.clone(this.workflow.configuration);
        const valid = this.modifyJSON(data, true, false);
        this.saveJSON(valid ? data : 'false');
      }
    });
  }


  encryptAllArguments(): void {
    const currentVariables = this.variableDeclarations.parameters;
    const typeArg = 'jobTemplate';

    let selectedAgent = [];

    const variablesToEncrypt = currentVariables.filter(variable => {
      if (variable.value) {
        if (variable.value.type === 'List' || variable.value.type === 'Map') {
          return variable.value.listParameters && variable.value.listParameters.some(param => param.value && param.value.default && param.value.default !== '');
        }
        return variable.value.default && variable.value.default !== '';
      }
      return false;
    });

    if (variablesToEncrypt.length === 0) {
      return;
    }

    const modal = this.modal.create({
      nzTitle: undefined,
      nzContent: EncryptArgumentModalComponent,
      nzAutofocus: null,
      nzData: {
        argu: variablesToEncrypt,
        selectedAgent,
        type: typeArg,
        isBulkOperation: true,
        controllerId: this.schedulerId
      },
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: false
    });

    modal.afterClose.subscribe(result => {
      if (result) {
        result.forEach((encryptedArg, index) => {
          let currentVariable = variablesToEncrypt[index];
          let actualVariable = this.findActualVariable(currentVariable.name);

          if (encryptedArg && encryptedArg.value) {
            if (actualVariable.value.type === 'List' || actualVariable.value.type === 'Map') {
              for (let val in this.orderPreparation.parameters) {
                if (val === actualVariable.name) {
                  if (Array.isArray(this.orderPreparation.parameters[val].listParameters)) {
                    this.orderPreparation.parameters[val].listParameters.forEach((param, paramIndex) => {
                      let encryptedParam = encryptedArg.value.listParameters.find(p => p.name === param.name);
                      if (encryptedParam) {
                        this.orderPreparation.parameters[val].listParameters[paramIndex].default = encryptedParam.value.default;
                      }
                    });
                  }
                }
              }
            } else {
              // Update non-List/Map parameters
              for (let val in this.orderPreparation.parameters) {
                if (val === actualVariable.name) {
                  if (this.orderPreparation.parameters[val]?.default !== undefined) {
                    this.orderPreparation.parameters[val].default = encryptedArg.value.default;
                  } else {
                    this.orderPreparation.parameters[val] = {type: 'String', default: encryptedArg.value.default};
                  }
                }
              }
            }
          }
        });

        this.workflow.configuration.orderPreparation = this.orderPreparation;
        this.updateOrderPreparation();
        const data = this.coreService.clone(this.workflow.configuration);
        const valid = this.modifyJSON(data, true, false);
        this.saveJSON(valid ? data : 'false');
      }
    });
  }

  findActualVariable(name: string) {
    return this.variableDeclarations.parameters.find(variable => variable.name === name);
  }


  private fetchTags(): void {
    this.coreService.post('tags/order', {
      search: '',
      controllerId: this.schedulerId
    }).subscribe({
      next: (res: any) => {
        this.allTags = res.tags.sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
        // this.allTags = res.results;
        // this.allTags = this.allTags.map((item) => {
        //   return item.name;
        // })
      }
    });
  }

  onChange(value: string): void {
    this.filteredOptions = this.allTags.filter(option => option.toLowerCase().indexOf(value.toLowerCase()) !== -1);
    this.filteredOptions = this.filteredOptions.filter((tag) => {
      return this.selectedNode.obj.tags.indexOf(tag) == -1;
    })
  }

  handleClose(removedTag: {}): void {
    this.selectedNode.obj.tags = this.selectedNode.obj.tags.filter(tag => tag !== removedTag);
  }

  sliceTagName(tag: string): string {
    const isLongTag = tag.length > 20;
    return isLongTag ? `${tag.slice(0, 20)}...` : tag;
  }

  showInput(): void {
    this.inputVisible = true;
    this.filteredOptions = this.allTags;
    setTimeout(() => {
      this.inputElement?.nativeElement.focus();
    }, 10);
  }

  handleInputConfirm(): void {
    if (this.inputValue && this.orderTags.indexOf(this.inputValue) === -1 && this.workflowService.isValidTag(this.inputValue)) {
      this.selectedNode.obj.tags = [...this.selectedNode.obj.tags, this.inputValue];
    }
    this.inputValue = '';
    this.inputVisible = false;
  }

  onJobTags(jobData: any) {
    this.jobTags = jobData.tags;
    this.selectedJob = jobData.jobName;
    this.storeJobTags();
  }

  helpPage(key): void {
    this.coreService.openHelpPage(key);
  }

  notes(): void {
    const modal = this.modal.create({
      nzTitle: undefined,
      nzContent: NoteComponent,
      nzClassName: 'custom-resizable-modal',
      nzData: {
        preferences: this.preferences,
        width: this.modalWidth,
        height: this.modalHeight,
        objectName: this.workflow.name,
        objectType: 'WORKFLOW'
      },
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: false,
      nzStyle: {width: this.modalWidth + 'px', height: this.modalHeight + 'px', minWidth: '300px', minHeight: '200px'}
    });

    modal.afterClose.subscribe((result) => {
      if (result && result.objectName) {
        if (this.workflow && this.workflow.hasNote) {
          this.workflow.hasNote.notified = false;
        }
      }
    });
  }

  showHistoryLog() {
    this.modal.create({
      nzTitle: undefined,
      nzContent: HistoryLogDialogComponent,
      nzClassName: 'lg',
      nzData: {
        preferences: this.preferences,
        objectName: this.workflow.name,
        objectType: ['WORKFLOW'],
      },
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: false
    })
  }

  videoPage(type: string) {
    let key = '';
    if (type == 'Job') {
      key = 'first-job';
    } else if (type == 'Try') {
      key = 'try-catch-instruction';
    } else if (type == 'Cycle') {
      key = 'cycle-instruction';
    } else if (type == 'If') {
      key = 'if-instruction';
    }  else if (type == 'Finish') {
      key = 'finish-instruction';
    } else if (type == 'Fork') {
      key = 'fork-join-instruction'
    } else if (type == 'Fail') {
      key = 'fail-instruction'
    } else if (type == 'Lock') {
      key = 'lock-instruction'
    }
    this.coreService.openVideoPage(key);
  }

}
