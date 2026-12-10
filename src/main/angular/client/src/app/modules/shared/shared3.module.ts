import {NgModule} from '@angular/core';
import {CommonModule} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {TranslateDirective, TranslatePipe} from '@ngx-translate/core';
import {NzModalModule} from 'ng-zorro-antd/modal';
import {NzDropDownModule} from 'ng-zorro-antd/dropdown';
import {NzTooltipDirective, NzTooltipModule} from 'ng-zorro-antd/tooltip';
import {NzPopoverModule} from "ng-zorro-antd/popover";
import {OverlayModule} from '@angular/cdk/overlay';
import {
  AboutModalComponent,
  BreakingChangesComponent,
  InfoMenuComponent,
  SigningCertificateExpirationComponent,
  StepGuideComponent
} from '../../components/info-menu/info-menu.component';
import {RichTooltipDirective} from '../../directives/rich-tooltip.directive';
import {RichTooltipContentComponent} from '../../components/rich-tooltip/rich-tooltip-content.component';
import {GlossaryHostDirective} from '../../directives/glossary-host.directive';
import {GlossaryPopoverComponent} from '../../components/glossary-popover/glossary-popover.component';

const MODULES = [CommonModule, FormsModule, TranslatePipe, TranslateDirective, NzTooltipModule, NzPopoverModule,
  NzModalModule, NzDropDownModule, OverlayModule];
const EXPORTS = [InfoMenuComponent];

@NgModule({
    imports: [
        ...MODULES,
        NzTooltipDirective,
    ],
  declarations: [
    ...EXPORTS,
    AboutModalComponent,
    StepGuideComponent,
    BreakingChangesComponent,
    SigningCertificateExpirationComponent,
    RichTooltipDirective,
    RichTooltipContentComponent,
    GlossaryHostDirective,
    GlossaryPopoverComponent,
  ],
  exports: [...MODULES, ...EXPORTS, RichTooltipDirective, RichTooltipContentComponent, GlossaryHostDirective]
})
export class Shared3Module {
}
