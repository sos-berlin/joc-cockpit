import { ChangeDetectorRef, Component, Input, inject} from '@angular/core';
import {NZ_MODAL_DATA, NzModalRef, NzModalService} from 'ng-zorro-antd/modal';
import {TranslateService} from '@ngx-translate/core';
import {CoreService} from '../../services/core.service';
import {DataService} from "../../services/data.service";
import {forkJoin} from 'rxjs';
import {mdToHtml} from '../../directives/rich-tooltip.directive';
import {AuthService} from '../guard/auth.service';
import {
  BREAKING_CHANGES_URL,
  CHANGE_MANAGEMENT_URL,
  getBreakingChangesGotIt,
  getRelease,
  hasBreakingChangePermission,
  isBreakingChangeForUpgrade,
  parseBreakingChanges
} from './breaking-changes';

@Component({
  standalone: false,
  selector: 'app-about',
template: `
  <div class="modal-header">
    <h4 class="modal-title">
      <span>{{'info.button.aboutJS7' | translate}}</span>
    </h4>
    <button type="button" class="close" aria-label="Close" (click)="modalService.destroy()">
      <span aria-hidden="true" class="fa fa-times-circle"></span>
    </button>
  </div>
  <div class="modal-body p-a">
    @if (isLoaded) {
      <div class="row">
        <div class="col-sm-3">
          <img class="p-t-xs m-l logo-for-default" [ngClass]="{'m-l-sm': validUntil}"
               src="./assets/images/JS7-logo-default-theme.png" alt="JS7" [width]="validUntil ? 122 : 100">
          <img class="p-t-xs m-l logo-for-light" [ngClass]="{'m-l-sm': validUntil}"
               src="./assets/images/JS7-logo-light-theme.png" alt="JS7" [width]="validUntil ? 122 : 100">
          <img class="p-t-xs m-l logo-for-dark" [ngClass]="{'m-l-sm': validUntil}"
               src="./assets/images/JS7-light-dark-theme.png" alt="JS7" [width]="validUntil ? 122 : 100">
          <img class="p-t-xs m-l logo-for-grey" [ngClass]="{'m-l-sm': validUntil}"
               src="./assets/images/JS7-logo-grey-theme.png" alt="JS7" [width]="validUntil ? 122 : 100">
        </div>
        <div class=" col-sm-9">
          <div class="row" [ngStyle]="{'margin-top': versionData.gitHash ? 'auto' : '32px'}">
            <div class=" col-sm-12">
              <span>&copy; 2002-{{versionData.currentYear || currentYear}} <a class="text-primary" target="_blank"
                                                               href="https://www.sos-berlin.com">Software- und Organisations-Service GmbH.</a> </span>
            </div>
          </div>
          <div class="p-b-xs row">
            <div class="col-sm-12 text-black-lt">{{'info.label.allRightReserved' | translate}}</div>
          </div>
          @if (licenseType) {
            <div class="row">
              <label class="col-sm-3">{{'info.label.licenseType' | translate}}</label>
              <div class="col-sm-9">
                @if (licenseType !== 'OPENSOURCE') {
                  <span>
                    @if (licenseType == 'COMMERCIAL_INVALID') {
                      <i [appRichTooltip]="'info.tooltip.invalidLicense' | translate"
                         class="fa fa-times-circle text-danger" aria-hidden="true"></i>
                    }
                    {{'info.label.commercialLicense' | translate}}
                  </span>
                }
                @if (licenseType === 'OPENSOURCE') {
                  <span>{{'info.label.openSourceLicense' | translate}}</span>
                }
                @if (licenseType !== 'OPENSOURCE') {
                  <a class="text-primary text-hover-primary m-l-md"
                     (click)="checkLicense()">
                    @if (!isCompleted || isLoading) {
                      <i class="fa fa-refresh m-r-xs" [ngClass]="{'fa-spin': isLoading}"></i>
                    }
                    @if (isCompleted && !isLoading) {
                      <i class="fa fa-check p-r-xs"></i>
                    }
                    {{'info.button.checkLicense' | translate}}
                  </a>
                }
              </div>
            </div>
          }
          @if (licenseType && licenseType !== 'OPENSOURCE') {
            <div class="row m-t-xs">
              <label class="col-sm-3">{{'info.label.licenseValidity' | translate}}</label>
              <div class="col-sm-9"
                   [ngClass]="remainingDays < 1 ? 'text-danger' : remainingDays < 7 ? 'text-warning' : ''">
                <i>{{validFrom}}</i>
                -
                <i>{{validUntil}}</i>
              </div>
            </div>
          }
          @if (versionData.gitHash) {
            <div class="row m-t-xs">
              <label class="col-sm-3">JOC Cockpit</label>
              <div class=" col-sm-9">
                <span>{{versionData.gitHash}}</span>&nbsp;
                <span>{{versionData.version}} ({{versionData.date}})</span>
              </div>
            </div>
          }
        </div>
      </div>
    }
    @if (!isLoaded) {
      <div class="row">
        <div class="col-md-12">
          <div class="loading-center text-primary text min-ht-128">
            <div><i class="fa fa-refresh fa-lg fa-spin"></i></div>
          </div>
        </div>
      </div>
    }
  </div>
`
})
export class AboutModalComponent {
  versionData: any = {};
  isLoading = false;
  isLoaded = false;
  isCompleted = false;
  hasLicense = false;
  licenseType = '';
  validFrom = '';
  validUntil = '';
  remainingDays: number;
  currentYear = new Date().getFullYear();

  constructor(public modalService: NzModalRef, private coreService: CoreService, private dataService: DataService,
              private ref: ChangeDetectorRef) {
  }

  private stringToDate(date: any): any {
    if (sessionStorage['preferences']) {
      const n = JSON.parse(sessionStorage['preferences']);
      if (!n.zone) {
        return '';
      }
      return this.coreService.getDateByFormat(date, n.zone, n.dateFormat);
    } else {
      return this.coreService.getDateByFormat(date, null, 'DD.MM.YYYY HH:mm:ss');
    }
  }


  ngOnInit(): void {
    this.hasLicense = sessionStorage['hasLicense'] == 'true';
    if (sessionStorage['$SOS$accessTokenId']) {
      this.licenseType = sessionStorage['licenseType'];
      let validUntil = sessionStorage['licenseValidUntil'];
      if (validUntil && (this.hasLicense || this.licenseType !== 'OPENSOURCE')) {
        this.checkLicense()
      } else {
        this.isLoaded = true;
      }
      this.coreService.get('version.json').subscribe((data) => {
        this.versionData = data;
        this.ref.markForCheck();
      });
    } else {
      this.isLoaded = true;
    }
  }

  checkLicense(): void {
    if (!this.isLoading) {
      this.isLoading = true;
      this.coreService.post('joc/license', {}).subscribe({
        next: (data) => {
          this.licenseType = data.type;
          this.isCompleted = true;
          let recheckWarningFunc = false;
          if (sessionStorage['licenseValidUntil'] != data.validUntil) {
            recheckWarningFunc = true;
          }
          sessionStorage['licenseValidFrom'] = data.validFrom;
          sessionStorage['licenseValidUntil'] = data.validUntil;
          if (recheckWarningFunc) {
            this.dataService.reloadLicenseCheck.next(true);
          }
          this.isLoading = false;
          this.formatDate(data.validFrom, data.validUntil);
        }, error: () => {
          let validFrom = sessionStorage['licenseValidFrom'];
          let validUntil = sessionStorage['licenseValidUntil'];
          this.formatDate(validFrom, validUntil);
          this.isLoading = false;
          this.ref.markForCheck();
        }
      });
    }
  }

  private formatDate(validFrom: any, validUntil: any): void {
    this.isLoaded = true;
    if (validFrom) {
      this.validFrom = this.stringToDate(validFrom);
    }
    if (validUntil) {
      this.validUntil = this.stringToDate(validUntil);
      const differenceInTime = new Date(validUntil).getTime() - new Date().getTime();
      this.remainingDays = Math.floor(differenceInTime / (1000 * 3600 * 24));
    } else {
      this.remainingDays = 0;
    }
    this.ref.markForCheck();
  }
}

@Component({
  standalone: false,
  selector: 'app-step-guide',
  templateUrl: './step-guide-dialog.component.html'
})
export class StepGuideComponent {
  line1: string = '';
  line2: string = '';

  constructor(public modalService: NzModalRef, private translate: TranslateService, private coreService: CoreService) {
  }

  ngOnInit(): void {
    this.translate.get('info.message.line1').subscribe(translatedValue => {
      this.line1 = mdToHtml(translatedValue);
    });
    this.translate.get('info.message.line2').subscribe(translatedValue => {
      this.line2 = mdToHtml(translatedValue);
    });
  }

  onSubmit(type: any): void {
    this.modalService.close(type);
  }
}

@Component({
  standalone: false,
  selector: 'app-breaking-changes',
  templateUrl: './breaking-changes-dialog.component.html'
})
export class BreakingChangesComponent {
  readonly modalData: any = inject(NZ_MODAL_DATA);
  changeManagementUrl = CHANGE_MANAGEMENT_URL;

  constructor(public modalService: NzModalRef) {
  }

  onSubmit(type: any): void {
    this.modalService.close(type);
  }
}

@Component({
  standalone: false,
  selector: 'app-signing-certificate-expiration',
  templateUrl: './signing-certificate-dialog.component.html'
})
export class SigningCertificateExpirationComponent {
  readonly modalData: any = inject(NZ_MODAL_DATA);

  constructor(public modalService: NzModalRef) {
  }

  onSubmit(type: any): void {
    this.modalService.close(type);
  }
}

@Component({
  standalone: false,
  selector: 'app-info-menu',
  templateUrl: './info-menu.component.html'
})
export class InfoMenuComponent {
  @Input() isHeader: boolean = false;
  versionData: any = {};
  isLoggedIn = false;
  constructor(private modal: NzModalService, private coreService: CoreService, private authService: AuthService) {
  }

  ngOnInit(): void {
      this.isLoggedIn = !!sessionStorage['$SOS$accessTokenId'];
      this.coreService.get('version.json').subscribe((data) => {
        this.versionData = data;
      });
  }

  // Same selection as the automatic pop-up (LayoutComponent.openBreakingChangesModal), but read-only:
  // the dialog shows only Close and nothing is stored on close.
  showBreakingChanges(): void {
    forkJoin([
      this.coreService.get('version.json'),
      this.coreService.get(BREAKING_CHANGES_URL + '?v=' + new Date().getTime())
    ]).subscribe({
      next: ([versionData, breakingChangesData]) => {
        const release = getRelease(versionData?.version);
        if (!release) {
          return;
        }
        getBreakingChangesGotIt(this.coreService, (acknowledgedRelease: string) => {
          const permission = JSON.parse(this.authService.permission || '{}');
          const changes = parseBreakingChanges(breakingChangesData).filter(change => isBreakingChangeForUpgrade(change, acknowledgedRelease, release)
            && change.permissions.some(path => hasBreakingChangePermission(permission, path)));
          this.modal.create({
            nzTitle: undefined,
            nzContent: BreakingChangesComponent,
            nzClassName: 'w-760',
            nzData: {
              version: release,
              changes,
              manual: true
            },
            nzFooter: null,
            nzAutofocus: null,
            nzClosable: false,
            nzMaskClosable: false
          });
        });
      }, error: () => {
      }
    });
  }
  about(): any {
    this.modal.create({
      nzTitle: undefined,
      nzContent: AboutModalComponent,
      nzFooter: null,
      nzClosable: false,
      nzMaskClosable: false
    });
  }

  openVideoContext(): void {
    this.coreService.openVideoContextList();
  }

}
