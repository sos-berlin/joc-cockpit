import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, ComponentRef, Directive, ElementRef, EventEmitter,
  OnDestroy, OnInit, Optional, Output, Renderer2, ViewContainerRef
} from '@angular/core';
import {NgControl} from '@angular/forms';
import {TranslateService} from '@ngx-translate/core';
import {Subscription} from 'rxjs';
import {CoreService} from '../services/core.service';

/**
 * JOC-2364: the warning icon shown by ExpressionHintDirective. The text "Convert: <fix>" is shown
 * with appRichTooltip; a click puts the fix into the input.
 */
@Component({
  standalone: false,
  selector: 'app-expression-hint-icon',
  template: '<i class="fa fa-exclamation-triangle" [appRichTooltip]="tooltip" (click)="onClick($event)"></i>',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    style: 'position: absolute; right: 22px; top: 50%; transform: translateY(-50%); color: #faad14; cursor: pointer; z-index: 2; line-height: 1;',
    class: 'expression-hint'
  }
})
export class ExpressionHintIconComponent {
  tooltip = '';
  @Output() apply = new EventEmitter<void>();

  constructor(private cdr: ChangeDetectorRef) {
  }

  setTooltip(tooltip: string): void {
    if (this.tooltip !== tooltip) {
      this.tooltip = tooltip;
      this.cdr.markForCheck();
      this.cdr.detectChanges();
    }
  }

  onClick(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.apply.emit();
  }
}

/**
 * JOC-2364: shows a warning icon in an input whose value an earlier GUI version stored wrongly
 * (see CoreService.expressionHint), e.g. an expression stored as text: "$a ++ $b".
 * A click on the icon puts the suggested value into the field (one-click fix). Nothing is changed
 * without the click; the component saves the object as usual (ngModelChange and blur are emitted).
 */
@Directive({
  standalone: false,
  selector: '[appExpressionHint]'
})
export class ExpressionHintDirective implements OnInit, OnDestroy {
  private iconRef: ComponentRef<ExpressionHintIconComponent> | null = null;
  private fix: string | null = null;
  private subscription?: Subscription;

  constructor(private el: ElementRef<HTMLInputElement>, private renderer: Renderer2,
              private viewContainerRef: ViewContainerRef,
              @Optional() private ngControl: NgControl, private coreService: CoreService,
              private translate: TranslateService) {
  }

  ngOnInit(): void {
    if (this.ngControl && this.ngControl.valueChanges) {
      this.subscription = this.ngControl.valueChanges.subscribe((value) => this.update(value));
    }
    setTimeout(() => this.update(this.ngControl ? this.ngControl.value : this.el.nativeElement.value), 0);
  }

  ngOnDestroy(): void {
    if (this.subscription) {
      this.subscription.unsubscribe();
    }
    this.removeIcon();
  }

  private update(value: any): void {
    this.fix = this.coreService.expressionHint(value);
    if (this.fix === null) {
      this.removeIcon();
      return;
    }
    if (!this.iconRef) {
      this.createIcon();
    }
    if (this.iconRef) {
      // appRichTooltip renders Markdown: show the value as code so that * _ ^ etc. are shown as typed
      const value = this.fix.includes('`') ? this.fix : '`' + this.fix + '`';
      this.iconRef.instance.setTooltip(this.translate.instant('inventory.button.convert') + ': ' + value);
    }
  }

  private createIcon(): void {
    const parent = this.renderer.parentNode(this.el.nativeElement);
    if (!parent) {
      return;
    }
    if (getComputedStyle(parent).position === 'static') {
      this.renderer.setStyle(parent, 'position', 'relative');
    }
    // the component is inserted directly after the input
    this.iconRef = this.viewContainerRef.createComponent(ExpressionHintIconComponent);
    this.iconRef.instance.apply.subscribe(() => this.applyFix());
  }

  private applyFix(): void {
    const input = this.el.nativeElement;
    if (this.fix === null || input.disabled || input.readOnly) {
      return;
    }
    const fix = this.fix;
    if (this.ngControl) {
      if (this.ngControl.control) {
        this.ngControl.control.setValue(fix);
        this.ngControl.control.markAsDirty();
      }
      this.ngControl.viewToModelUpdate(fix);
    } else {
      input.value = fix;
    }
    input.dispatchEvent(new Event('blur'));
  }

  private removeIcon(): void {
    if (this.iconRef) {
      this.iconRef.destroy();
      this.iconRef = null;
    }
  }
}
