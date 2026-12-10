import {NgModule} from '@angular/core';
import {NzTableModule} from 'ng-zorro-antd/table';
import {NzInputNumberModule} from 'ng-zorro-antd/input-number';
import {NzSelectModule} from 'ng-zorro-antd/select';
import {NzSpinModule} from 'ng-zorro-antd/spin';
import {NzInputModule} from 'ng-zorro-antd/input';
import {NzCollapseModule} from 'ng-zorro-antd/collapse';
// import {NzMessageModule} from 'ng-zorro-antd/message';
import {NzTreeSelectModule} from 'ng-zorro-antd/tree-select';
import {NzDatePickerModule} from 'ng-zorro-antd/date-picker';
import {NzAutocompleteModule} from "ng-zorro-antd/auto-complete";
import {NzMentionModule} from "ng-zorro-antd/mention";
import {NzRadioModule} from 'ng-zorro-antd/radio';
import {NzTagModule} from "ng-zorro-antd/tag";
import {NzTimePickerModule} from 'ng-zorro-antd/time-picker';
import {NzSwitchModule} from 'ng-zorro-antd/switch';
import {NzUploadModule} from 'ng-zorro-antd/upload';
import {DragDropModule} from '@angular/cdk/drag-drop';
import {OverlayModule} from '@angular/cdk/overlay';
import {Shared2Module} from './shared2.module';
import {ExpressionHintDirective, ExpressionHintIconComponent} from '../../directives/expression-hint.directive';
import {ChartsModule} from "../charts/charts.module";
import {NzTooltipComponent, NzTooltipDirective} from "ng-zorro-antd/tooltip";
// RichTooltipDirective and RichTooltipContentComponent are declared in Shared3Module (via Shared2Module)
import {
  DurationPipe,
  DurationFromCurrentPipe,
  ConvertTimePipe,
  StringDateFormatePipe,
  GroupByPipe
} from '../../pipes/core.pipe';
import {
  NumberArrayRegexValidator,
  DurationRegexValidator,
  RegexValidator,
  IdentifierValidator,
  IdentifierWithQuotesValidator,
  ResizableDirective,
  MaximumDirective,
  AutofocusDirective,
  TimeValidatorDirective,
  TimeDurationValidatorDirective,
  TimeValidatorReqexDirective,
  TimeValidatorRelativeReqexDirective,
  TimeRegexValidator,
  RelativeDateValidator,
  RelativeDateRegexValidator,
  FacetValidator,
  UrlValidator,
  NegativeTimeRegexValidator,
  NegativeRelativeTimeRegexValidator,
  TimeValidatorRelativeStartReqexDirective,
  TagValidator,
  MultiUnitRelativeDateValidatorDirective,
  JsonValueTriggerDirective
} from '../../directives/core.directive';
import {ToggleComponent} from '../../components/toggle/toggle.component';
import {CommentModalComponent} from '../../components/comment-modal/comment.component';
import {TreeComponent} from '../../components/tree-navigation/tree.component';
import {EditFilterModalComponent} from '../../components/filter-modal/filter.component';
import {ConfirmModalComponent} from '../../components/comfirm-modal/confirm.component';
import {StartUpModalComponent} from '../start-up/start-up.component';
import {CalendarModalComponent} from '../../components/calendar-modal/calendar.component';
import {ResumeOrderModalComponent} from '../../components/resume-modal/resume.component';
import {
  ChangeParameterModalComponent,
  ModifyStartTimeModalComponent
} from '../../components/modify-modal/modify.component';
import {OrderVariableComponent} from '../../components/order-variable/order-variable.component';
import {ValueEditorComponent} from '../../components/value-editor/value.component';
import {FileTransferSearchComponent} from '../file-transfer/file-transfer.component';
import {AuditLogInputComponent} from '../../components/audit-log-input/audit-log-input.component';
import {
  WorkflowTreeStructureComponent
} from '../../components/workflow-tree-structure/workflow-tree-structure.component';
import {SearchComponent} from '../../components/search/search.component';
import {PermissionViewComponent} from "../../components/permission-view/permission-view.component";
import {SelectDocumentComponent} from "../../components/select-document/select-document.component";
import {AgentSelectionComponent} from "../../components/agent-selection/agent-selection.component";
import {NodePositionComponent} from "../../components/node-position/node-position.component";
import {GraphicalViewModalComponent} from '../../components/graphical-view-modal/graphical-view-modal.component';
import {MultiSelectComponent} from "../../components/multi-select/multi-select.component";
import {SearchInputComponent} from "../../components/search-input/search-input.component";
import {SelectInputComponent} from "../../components/select-input/select-input.component";
import {FileUploaderComponent} from '../../components/file-uploader/file-uploader.component';
import {DateInputComponent} from "../../components/date-input/date-input.component";
import {NzProgressModule} from "ng-zorro-antd/progress";
import {ApprovalModalComponent} from "../../components/approval-modal/approval-modal.component";
import {PriorityModalComponent} from "../../components/priority-modal/priority-modal.component";
import {HelpViewerComponent} from "../../components/help-viewer/help-viewer.component";
import {NzResultComponent} from "ng-zorro-antd/result";
import {CodeMirrorModule} from "../codemirror-editor/codemirror-editor.module";
import {NoteComponent} from "../../components/notes/note.component";
import {VideoViewerComponent} from '../../components/video-viewer/video-viewer.component';
import {VideoContextComponent} from '../../components/video-viewer/video-context.component';
import {LogConsoleComponent, LogConsoleModalComponent} from '../../components/log-console/log-console.component';
import {NzSpaceCompactComponent, NzSpaceComponent} from "ng-zorro-antd/space";
import {NzColorPickerComponent} from "ng-zorro-antd/color-picker";
import {NzResizableDirective} from "ng-zorro-antd/resizable";
import {JsonEditorComponent} from 'ang-jsoneditor';

const MODULES = [Shared2Module, NzTableModule, DragDropModule, OverlayModule, NzCollapseModule,
  NzInputNumberModule, NzSpinModule, NzAutocompleteModule, NzMentionModule, NzTagModule, NzSelectModule,
  NzInputModule, NzRadioModule, ChartsModule, NzTreeSelectModule, CodeMirrorModule,
  NzDatePickerModule, NzTimePickerModule, NzUploadModule, NzProgressModule, NzSwitchModule];
const COMPONENTS = [CommentModalComponent, EditFilterModalComponent, ConfirmModalComponent,
  CalendarModalComponent, ResumeOrderModalComponent, GraphicalViewModalComponent, ChangeParameterModalComponent,
  ModifyStartTimeModalComponent, ApprovalModalComponent, PriorityModalComponent, HelpViewerComponent, VideoViewerComponent, VideoContextComponent, LogConsoleModalComponent, LogConsoleComponent, ExpressionHintIconComponent];
const PIPES = [DurationPipe, StringDateFormatePipe, DurationFromCurrentPipe, ConvertTimePipe, GroupByPipe];
const DIRECTIVES = [TimeValidatorDirective,TimeDurationValidatorDirective,TimeValidatorReqexDirective,TimeValidatorRelativeReqexDirective, TimeValidatorRelativeStartReqexDirective, TimeRegexValidator, NegativeRelativeTimeRegexValidator,NegativeTimeRegexValidator, RegexValidator, RelativeDateValidator,
  RelativeDateRegexValidator, UrlValidator, ResizableDirective, MaximumDirective, NumberArrayRegexValidator, DurationRegexValidator, IdentifierValidator,IdentifierWithQuotesValidator, TagValidator,
  FacetValidator, AutofocusDirective, MultiUnitRelativeDateValidatorDirective, JsonValueTriggerDirective, ExpressionHintDirective];
const EXPORTS = [...PIPES, ...DIRECTIVES, ToggleComponent, OrderVariableComponent, FileTransferSearchComponent, AuditLogInputComponent,
  StartUpModalComponent, TreeComponent, AgentSelectionComponent, ValueEditorComponent, WorkflowTreeStructureComponent, NodePositionComponent, SearchComponent,
  SelectDocumentComponent, PermissionViewComponent, MultiSelectComponent, SearchInputComponent, SelectInputComponent, FileUploaderComponent, DateInputComponent, NoteComponent,
  LogConsoleComponent];

@NgModule({
    imports: [
        ...MODULES,
        NzResultComponent,
        NzTooltipDirective,
        NzTooltipComponent,
        NzSpaceComponent,
        NzColorPickerComponent,
        NzResizableDirective,
        NzSpaceCompactComponent,
        JsonEditorComponent,
    ],
  declarations: [
    ...COMPONENTS,
    ...EXPORTS
  ],
  exports: [...MODULES, ...EXPORTS]
})
export class SharedModule {
}
