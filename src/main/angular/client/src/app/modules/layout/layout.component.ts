import { ChangeDetectorRef, Component, HostListener, NgZone, ViewChild} from '@angular/core';
import {ActivatedRoute, Router, NavigationStart, NavigationEnd, NavigationError} from '@angular/router';
import {TranslateService} from '@ngx-translate/core';
import {ToastrService} from 'ngx-toastr';
import {NzModalService} from 'ng-zorro-antd/modal';
import {forkJoin, of, Subscription} from 'rxjs';
import {catchError} from 'rxjs/operators';
import {isEmpty} from 'underscore';
import {NzConfigService} from 'ng-zorro-antd/core/config';
import {CoreService} from '../../services/core.service';
import {DataService} from '../../services/data.service';
import {PopupService} from "../../services/popup.service";
import {AuthService, OIDCAuthService} from '../../components/guard';
import {HeaderComponent} from '../../components/header/header.component';
import {
  BreakingChangesComponent,
  SigningCertificateExpirationComponent,
  StepGuideComponent
} from '../../components/info-menu/info-menu.component';
import {
  BreakingChange,
  BREAKING_CHANGES_URL,
  compareReleases,
  getBreakingChangesGotIt,
  getRelease,
  hasBreakingChangePermission,
  isBreakingChangeForUpgrade,
  parseBreakingChanges
} from '../../components/info-menu/breaking-changes';
import {
  getRemainingDays,
  getSigningCertificateExpiration,
  getSigningCertificateId,
  getSigningCertificateRemindMeAfterKey,
  isSigningCertificateOwner
} from '../../components/info-menu/signing-certificate';
import {ChangePasswordComponent} from "../../components/change-password/change-password.component";

declare const $: any;

@Component({
  standalone: false,
  selector: 'app-layout',
  templateUrl: './layout.component.html',

})
export class LayoutComponent {
  preferences: any = {};
  schedulerIds: any = {};
  permission: any;
  remainingSessionTime = '';
  interval: any;
  tabsMap = new Map();
  currentTime = '';
  surveyDate = '';
  subscription1: any = Subscription;
  subscription2: any = Subscription;
  subscription3: any = Subscription;
  subscription4: any = Subscription;
  subscription5: any = Subscription;
  subscription6: any = Subscription;
  isLogout = false;
  loading = false;
  isHide = false;
  sessionTimeout = 0;
  isTouch = false;
  isProfileLoaded = false;
  isPropertiesLoaded = false;
  isPopupOpen = false;
  isSigningCertificateChecked = false;
  isChangePasswordPopupOpen = false;
  isGlobalSettingCall = false;
  count = 0;
  count2 = 0;
  currentDate = new Date();
  licenseDate: Date;
  warningMessage: string;
  warningMessage2: string;
  private routerSub: Subscription;
  @ViewChild(HeaderComponent, {static: false}) child: any;
  @ViewChild('customTpl', {static: true}) customTpl: any;

  constructor(public coreService: CoreService, private route: ActivatedRoute, private authService: AuthService, private router: Router,
              private dataService: DataService, public translate: TranslateService, private toasterService: ToastrService, private popoutService: PopupService,
              private nzConfigService: NzConfigService, private modal: NzModalService, private oauthService: OIDCAuthService,
              private ngZone: NgZone, private cdr: ChangeDetectorRef) {
    this.subscription1 = dataService.eventAnnounced$.subscribe(res => {
      this.refresh(res);
    });
    this.subscription2 = dataService.switchSchedulerAnnounced$.subscribe(res => {
      this.changeScheduler(res);
    });
    this.subscription3 = dataService.isProfileReload.subscribe(res => {
      if (res) {
        this.schedulerIds = JSON.parse(this.authService.scheduleIds);
        if (this.schedulerIds && this.schedulerIds.selected) {
          this.getUserProfileConfiguration(this.schedulerIds.selected, this.authService.currentUserData, true);
        }
        this.cdr.markForCheck();
      }
    });
    this.subscription4 = dataService.resetProfileSetting.subscribe(res => {
      if (res && sessionStorage['preferences']) {
        this.preferences = JSON.parse(sessionStorage['preferences']) || {};
        this.cdr.markForCheck();
      }
    });

    this.subscription5 = router.events.subscribe((event) => {
      if (event instanceof NavigationEnd) {
        if (!this.isChangePasswordPopupOpen && this.authService.currentUserData && (this.authService.forcePasswordChange == true || this.authService.forcePasswordChange == 'true')) {
          this.isChangePasswordPopupOpen = true;
          this.changePassword();
        }
        if (this.loading) {
          setTimeout(() => {
            LayoutComponent.calculateHeight();
          }, 50)
        }
      }
    });

    this.subscription6 = dataService.reloadLicenseCheck.subscribe(res => {
      if (res == true) {
        this.checkLicenseExpireDate();
      }
    });
  }

  static calculateHeight(): void {
    const navBar = $('#navbarId');
    if (navBar.hasClass('in')) {
      navBar.removeClass('in');
    }
    const headerHt = $('.fixed-top').height() || 70;
    $('.app-body').css({'margin-top': headerHt + 'px'});
    $('.max-ht').css({'max-height': 'calc(100vh - ' + (headerHt + 56) + 'px)'});
    $('.max-ht2').css({'max-height': 'calc(100vh - ' + (headerHt + 102) + 'px)'});
  }

  static setControllerPermission(permissions: any, controllerIds: any): any {
    if (permissions.controllers && controllerIds.selected && permissions.controllers[controllerIds.selected]) {
      return permissions.controllers[controllerIds.selected];
    } else {
      return permissions.controllerDefaults;
    }
  }

  refresh(args: { eventSnapshots: any[]; surveyDate?: string }): void {
    if (args.eventSnapshots && args.eventSnapshots.length > 0) {
      for (let j = 0; j < args.eventSnapshots.length; j++) {
        if ((args.eventSnapshots[j].eventType === 'ProblemEvent' || args.eventSnapshots[j].eventType === 'ProblemAsHintEvent' || args.eventSnapshots[j].eventType === 'NodeLossProblemEvent') && args.eventSnapshots[j].message) {
          if ((args.eventSnapshots[j].accessToken === this.authService.accessTokenId) || !args.eventSnapshots[j].accessToken) {
            if (args.eventSnapshots[j].eventType === 'ProblemEvent' || args.eventSnapshots[j].eventType === 'NodeLossProblemEvent') {
              this.toasterService.error(args.eventSnapshots[j].message);
            } else {
              this.toasterService.warning(args.eventSnapshots[j].message);
            }
            break;
          }
        }
      }
    }
    if (args.surveyDate) {
      this.surveyDate = this.coreService.stringToDate(this.preferences, args.surveyDate);
    }
  }

  ngOnInit(): void {
    ++this.count2;
    if (this.count2 > 8) {
      this.schedulerIds = {};
      return;
    }
    if (this.authService.accessTokenId) {
      if (this.authService.scheduleIds) {
        this.schedulerIds = JSON.parse(this.authService.scheduleIds) || {};
        if (!this.isProfileLoaded) {
          this.isProfileLoaded = true;
          this.getUserProfileConfiguration(this.schedulerIds.selected, this.authService.currentUserData, false);
        }
        if (!this.permission) {
          this.getPermissions();
        }
      } else if (!this.schedulerIds) {
        this.schedulerIds = {};
        this.getSchedulerIds();
      } else if (isEmpty(this.schedulerIds) && !this.loading) {
        this.getSchedulerIds();
      }
    } else {
      this.authenticate();
    }
  }

  checkLicenseExpireDate() {
    if (sessionStorage.getItem('licenseValidUntil')) {
      if (!this.isGlobalSettingCall) {
        this.isGlobalSettingCall = true;
        this.coreService.post('configurations', {configurationType: 'GLOBALS'}).subscribe({
          next: (res) => {
            this.isGlobalSettingCall = false;
            let flag = false;
            let timeZone = '';
            if (res.configurations[0] && res.configurations[0].configurationItem) {
              const configuration = JSON.parse(res.configurations[0].configurationItem);
              timeZone = configuration?.dailyplan?.time_zone?.value;
              if (configuration?.joc) {
                flag = configuration.joc.disable_warning_on_license_expiration;
                if(configuration?.joc?.approval_requestor_role && configuration?.joc?.approval_requestor_role.value){
                  const role = configuration?.joc?.approval_requestor_role.value
                  sessionStorage.setItem('$SOS$APPROVALREQUESTORROLE', role);
                }
              }
            }
            if (!timeZone) {
              timeZone = res.defaultGlobals?.dailyplan?.time_zone?.default;
            }
            sessionStorage.setItem('$SOS$DAILYPLANTIMEZONE', timeZone);
            this._checkLicenseExpireDate(flag);
          }, error: () => {
            this.isGlobalSettingCall = false;
            this._checkLicenseExpireDate();
          }
        });
      }
    } else if (this.preferences.licenseReminderDate) {
      this.preferences.licenseReminderDate = null;
      this.preferences.licenseExpirationWarning = false;
      this.warningMessage = '';
      this.saveLicenseReminderDate();
    }
  }

  private _checkLicenseExpireDate(isDisable = false): void {
    const date = this.preferences.licenseReminderDate;
    this.licenseDate = new Date(sessionStorage.getItem('licenseValidUntil'));
    const differenceInTime = this.licenseDate.getTime() - this.currentDate.getTime();
    const remainingDays = Math.floor(differenceInTime / (1000 * 3600 * 24));
    if (date && remainingDays !== 0 && differenceInTime > 0
    ) {
      if (parseInt(date, 10) > new Date().getTime()) {
        return;
      }
    }
    if (this.preferences.licenseExpirationWarning && !date) {
      this.preferences.licenseReminderDate = remainingDays > 30 ? new Date().setMonth(new Date().getMonth() + 1) : this.preferences.licenseReminderDate = remainingDays > 7 ? new Date().setDate(new Date().getDate() + 7) : new Date(this.licenseDate).setDate(new Date(this.licenseDate).getDate() - 1);
      if (remainingDays !== 30 && remainingDays !== 7) {
        return;
      }
    }
    if (isDisable && remainingDays > 0) {
      return;
    }
    if (remainingDays < 61) {
      if (differenceInTime < 0) {
        this.translate.get('license.secondWarning', {date: this.coreService.getDateByFormat(this.licenseDate, this.preferences.zone, this.preferences.dateFormat)}).subscribe(translatedValue => {
          this.warningMessage2 = translatedValue;
          this.cdr.markForCheck();
        });
      } else {
        if (remainingDays == 0) {
          this.warningMessage2 = 'Hide';
        }
        this.translate.get('license.firstWarning', {date: this.coreService.getDateByFormat(this.licenseDate, this.preferences.zone, this.preferences.dateFormat)}).subscribe(translatedValue => {
          this.warningMessage = this.coreService.convertTextToLink(translatedValue, 'mailto:sales@sos-berlin.com');
          this.cdr.markForCheck();
        });
      }
    } else {
      this.warningMessage = '';
    }
  }

  remindLater() {
    this.preferences.licenseReminderDate = new Date().setDate(new Date().getDate() + 1);
    this.preferences.licenseExpirationWarning = true;
    this.warningMessage = '';
    this.saveLicenseReminderDate();
  }

  gotIt() {
    const differenceInTime = this.licenseDate.getTime() - this.currentDate.getTime();
    const remainingDays = Math.floor(differenceInTime / (1000 * 3600 * 24));
    if (remainingDays > 30) {
      this.preferences.licenseReminderDate = new Date().setMonth(new Date().getMonth() + 1);
    } else if (remainingDays > 7) {
      this.preferences.licenseReminderDate = new Date().setDate(new Date().getDate() + 7);
    } else {
      this.preferences.licenseReminderDate = new Date(this.licenseDate).setDate(new Date(this.licenseDate).getDate() - 1);
    }
    this.preferences.licenseExpirationWarning = true;
    this.saveLicenseReminderDate();
    this.warningMessage = '';
  }

  private saveLicenseReminderDate(): void {
    const configObj = {
      controllerId: this.schedulerIds.selected,
      accountName: this.authService.currentUserData,
      profileItem: JSON.stringify(this.preferences)
    };
    sessionStorage['preferences'] = configObj.profileItem;
    this.coreService.post('profile/prefs/store', configObj).subscribe();
  }

  ngOnDestroy(): void {
    clearInterval(this.interval);
    this.subscription1.unsubscribe();
    this.subscription2.unsubscribe();
    this.subscription3.unsubscribe();
    this.subscription4.unsubscribe();
    this.subscription5.unsubscribe();
    this.subscription6.unsubscribe();
    if (this.routerSub) {
      this.routerSub.unsubscribe();
    }
  }

  @HostListener('window:resize')
  onResize(): void {
    LayoutComponent.calculateHeight();
  }

  @HostListener('window:click')
  onClick(): void {
    if (!this.isLogout) {
      this.refreshSession();
    }
  }

  @HostListener('window:refresh-session')
  onSessionRefresh(): void {

    if (!this.isLogout) {
      this.refreshSession();
    }
  }


  @HostListener('window:beforeunload')
  onWindowClose() {
    this.popoutService.closePopoutModal();
  }

  changeScheduler(controller: string): void {
    if (this.schedulerIds.selected === controller) {
      return;
    }
    this.child.switchScheduler = true;
    this.schedulerIds.selected = controller;
    const key = this.schedulerIds.selected;
    this.tabsMap.set(key, JSON.stringify(this.coreService.getTabs()));
    localStorage.setItem('$SOS$SELECTEDID', controller);
    this.coreService.post('controller/switch', {controllerId: this.schedulerIds.selected}).subscribe(() => {
      this.coreService.post('controller/ids', {}).subscribe((res) => {
        if (res) {
          let previousData = this.tabsMap.get(controller);
          if (previousData) {
            previousData = JSON.parse(previousData);
            this.coreService.setTabs(previousData);
          } else {
            this.coreService.setDefaultTab();
          }
          this.authService.setIds(res);
          const permission = JSON.parse(this.authService.permission);
          permission.currentController = LayoutComponent.setControllerPermission(permission, this.schedulerIds);
          this.authService.setPermission(permission);
          this.authService.save();
          this.reloadUI();
        } else {
          let title = '';
          let msg = '';
          this.translate.get('error.message.oops').subscribe(translatedValue => {
            title = translatedValue;
          });
          this.translate.get('error.message.errorInLoadingScheduleIds').subscribe(translatedValue => {
            msg = translatedValue;
          });
          this.toasterService.error(title, msg);
        }
      });
    });
  }

  logout(timeout: any): void {
    this.popoutService.closePopoutModal();
    if (sessionStorage['$SOS$KEY'] || sessionStorage['clientFlowType'] === 'AUTHENTICATION') {
      this.oauthService.logOut(sessionStorage['$SOS$KEY']);
      delete sessionStorage['$SOS$KEY'];
    }
    this.isLogout = true;
    if (this.child) {
      this.child.isLogout = true;
    }
    this.coreService.post('authentication/logout', {}).subscribe({
      next: () => {
        this._logout(timeout);
      }, error: () => this._logout(timeout)
    });
  }

  reloadThemeAndLang(preferences: any): void {
    preferences = JSON.parse(sessionStorage['preferences']);
    $('#style-color').attr('href', './styles/' + preferences.theme + '-style.css');
    localStorage['$SOS$THEME'] = preferences.theme;
    localStorage['$SOS$LANG'] = preferences.locale;
    this.translate.setFallbackLang(preferences.locale);
    this.translate.use(preferences.locale);
    if (this.child) {
      this.child.reloadSettings();
    }
  }

  private getComments(flag = false, cb): void {
    if (!this.permission) {
      this.getPermissions(flag);
    }
    if (this.schedulerIds && this.schedulerIds.selected) {
      if (!this.isProfileLoaded) {
        this.isProfileLoaded = true;
        this.getUserProfileConfiguration(this.schedulerIds.selected, this.authService.currentUserData, false);
      }
      this.loadJocProperties(cb);
    } else {
      this.schedulerIds = {};
      this.loadJocProperties(cb);
    }
  }

  private loadJocProperties(cb): void {
    if (!this.isPropertiesLoaded) {
      this.isPropertiesLoaded = true;
      this.coreService.post('joc/properties', {}).subscribe({
        next: (result: any) => {
          this.coreService.setProperties(result);
          if (result.title) {
            document.title = 'JS7: ' + result.title;
          }
          if (result.licenseValidUntil) {
            sessionStorage['licenseValidUntil'] = result.licenseValidUntil;
            setTimeout(() => {
              this.checkLicenseExpireDate();
            }, 1500);
          }

          if (!this.loading) {
            this.init();
          }
          this.isPropertiesLoaded = false;
          if (this.preferences && (sessionStorage['$SOS$FORCELOGING'] === 'true' || sessionStorage['$SOS$FORCELOGING'] === true)) {
            this.preferences.auditLog = true;
          }
          cb();
        }, error: () => {
          this.ngOnInit();
          cb();
        }
      });
    }
  }

  private getPermissions(flag = false): void {
    if (!this.permission) {
      this.coreService.post('authentication/joc_cockpit_permissions', {}).subscribe((permission: any) => {
        permission.currentController = LayoutComponent.setControllerPermission(permission, this.schedulerIds);
        this.authService.setPermission(permission);
        this.authService.save();
        this.permission = permission;
        this.cdr.markForCheck();
        if (!sessionStorage['preferences']) {
          this.ngOnInit();
        }
        if (this.child) {
          this.child.reloadSettings();
        }
        if (flag) {
          this.ngZone.run(() => { this.loading = true; this.cdr.markForCheck(); setTimeout(() => window.dispatchEvent(new Event('resize')), 100); });
        }
        setTimeout(() => {
          if (!this.loading) {
            this.loadInit(false);
          }
        }, 10);
      });
    }
  }

  private getSchedulerIds(): void {
    this.coreService.post('controller/ids', {}).subscribe({
      next: (res: any) => {
        if (res && res.controllerIds && res.controllerIds.length > 0) {
          const ID = localStorage.getItem('$SOS$SELECTEDID');
          if (ID && ID !== 'null' && ID !== res.selected) {
            if (res.controllerIds.length > 0 && res.controllerIds.indexOf(ID) > -1) {
              res.selected = ID;
              this.coreService.post('controller/switch', {controllerId: ID}).subscribe();
            } else {
              localStorage.removeItem('$SOS$SELECTEDID');
            }
          }
          this.authService.setIds(res);
          this.authService.save();
          this.schedulerIds = res;
          this.cdr.markForCheck();
          this.getComments(false, () => {
          });
        } else {
          const preferences: any = {};
          this.getDefaultPreferences(preferences);
          sessionStorage['preferences'] = JSON.stringify(preferences);
          this.coreService.post('controllers/security_level', {}).subscribe({
            next: (result: any) => {
              this.checkSecurityControllers(result);
            }, error: () => this.checkSecurityControllers(null)
          });
        }
      }, error: (err) => {
        if (err.error && (err.message === 'Access denied' || err.error.message === 'Access denied')) {
          this.getComments(true, () => {
          });
          LayoutComponent.calculateHeight();
        } else {
          this.getComments(false, () => {
            this.router.navigate(['/start-up']).then();
          });
          setTimeout(() => {
            this.ngZone.run(() => { this.loading = true; this.cdr.markForCheck(); setTimeout(() => window.dispatchEvent(new Event('resize')), 100); });
          }, 10);
        }
      }
    });
  }

  private checkSecurityControllers(res): void {
    this.getComments(false, () => {
      if (res && res.controllers && res.controllers.length > 0) {
        this.router.navigate(['/controllers']).then();
      } else {
        this.router.navigate(['/start-up']).then();
      }
    });
    setTimeout(() => {
      this.ngZone.run(() => { this.loading = true; this.cdr.markForCheck(); setTimeout(() => window.dispatchEvent(new Event('resize')), 100); });
      this.loadInit(false, true);
    }, 10);
  }

  private authenticate(): any {
    if (typeof sessionStorage['logoutUrl'] == 'string') {
      this.navToLogin();
      return;
    }
    this.coreService.post('authentication/login', {}).subscribe({
      next: (data) => {
        this.authService.setUser(data);
        this.authService.save();
        this.getSchedulerIds();
        if (!this.isChangePasswordPopupOpen && this.authService.currentUserData && (this.authService.forcePasswordChange == true || this.authService.forcePasswordChange == 'true')) {
          this.isChangePasswordPopupOpen = true;
          this.changePassword();
        }
      }, error: () => {
        this.navToLogin();
      }
    });
  }

  private navToLogin(): void {
    let returnUrl = this.router.url.match(/login/) ? '/' : this.router.url;
    if (returnUrl === '/error' || returnUrl === 'error') {
      returnUrl = '/';
    }
    this.router.navigate(['login'], {queryParams: {returnUrl}}).then();
  }

  private init(): void {
    if (sessionStorage['preferences']) {
      this.preferences = JSON.parse(sessionStorage['preferences']) || {};
    } else {
      setTimeout(() => {
        this.init();
      }, 100);
      return;
    }
    if (!this.loading) {
      this.loadInit(false);
    }
  }

  private loadInit(isError: boolean, skip = false): void {
    this.sessionTimeout = parseInt(this.authService.sessionTimeout, 10);
    if (!skip) {
      if (this.permission && this.permission.joc && !this.authService.permissionCheck(this.router.url)) {
        this.router.navigate(['/error']).then();
      }
      if (sessionStorage['preferences'] || isError) {
        if (!this.permission) {
          this.permission = JSON.parse(this.authService.permission) || {};
        }
        this.ngZone.run(() => { this.loading = true; this.cdr.markForCheck(); setTimeout(() => window.dispatchEvent(new Event('resize')), 100); });
      } else {
        return;
      }
      if (!this.permission) {
        this.permission = JSON.parse(this.authService.permission) || {};
      }
      this.loadSettingConfiguration();
    }
    this.count = this.sessionTimeout / 1000;
    this.calculateTime();
    this.nzConfigService.set('empty', {nzDefaultEmptyContent: this.customTpl});
    setTimeout(() => {
      LayoutComponent.calculateHeight();
    }, 10);
  }

  private changePassword(): void {
    if (!sessionStorage['$SOS$FORCELOGING']) {
      setTimeout(() => {
        this.changePassword()
      }, 50);
      return;
    }
    this.modal.create({
      nzTitle: undefined,
      nzContent: ChangePasswordComponent,
      nzData: {
        username: this.authService.currentUserData,
        identityServiceName: this.authService.currentUserIdentityService.substring(this.authService.currentUserIdentityService.lastIndexOf(':') + 1)
      },
      nzFooter: null,
      nzAutofocus: null,
      nzClosable: false,
      nzMaskClosable: false
    }).afterClose.subscribe((result) => {
      this.isChangePasswordPopupOpen = false;
      if (result) {
        this.authService.forcePasswordChange = false;
        this.authService.save();
      } else {
        this.logout(null);
      }
    });
  }

  private _logout(timeout: any): void {
    this.authService.clearUser();
    this.authService.clearStorage();
    if (timeout) {
      sessionStorage.removeItem('$SOS$CONTROLLER');
      const returnUrl = this.router.url;
      let queryParams = {queryParams: {returnUrl}};
      if (!returnUrl || returnUrl.match(/login/)) {
        queryParams = undefined;
      } else {
        if (returnUrl === '/error' || returnUrl === 'error') {
          queryParams = undefined;
        }
        queryParams.queryParams.returnUrl = returnUrl;
      }
      this.router.navigate(['login'], queryParams).then();
    } else {
      localStorage.removeItem('logging');
      this.coreService.setDefaultTab();
      sessionStorage.clear();
      this.router.navigate(['login']).then();
    }
  }

  private refreshSession(): void {
    const inSec = (this.sessionTimeout / 1000 - 1);
    if (!(inSec > 60 && this.count > 60 && ((inSec - this.count) <= 12))) {
      if (!this.isTouch && this.sessionTimeout >= 0) {
        this.isTouch = true;
        this.coreService.post('touch', undefined).subscribe({
          next: res => {
            this.isTouch = false;
            if (res) {
              this.count = inSec;
            }
          }, error: () => this.isTouch = false
        });
      }
    }
  }

  private calculateTime(): void {
    if (this.interval) {
      clearInterval(this.interval);
    }
    this.interval = setInterval(() => {
      if (!this.preferences || !this.preferences.zone && sessionStorage['preferences']) {
        this.preferences = JSON.parse(sessionStorage['preferences']) || {};
        if (sessionStorage['licenseValidUntil']) {
          this.checkLicenseExpireDate();
        }
      }
      this.currentTime = this.coreService.stringToDate(this.preferences, new Date());
      if (this.sessionTimeout > 0) {
        this.count = this.count - 3;
        const s = Math.floor((this.count) % 60);
        const m = Math.floor((this.count / (60)) % 60);
        const h = Math.floor((this.count / (60 * 60)) % 24);
        const d = Math.floor(this.count / (60 * 60 * 24));

        const x = m > 9 ? m : '0' + m;
        const y = s > 9 ? s : '0' + s;

        if (d === 0 && h !== 0) {
          this.remainingSessionTime = h + 'h ' + x + 'm ' + y + 's';
        } else if (d === 0 && h === 0 && m !== 0) {
          this.remainingSessionTime = x + 'm ' + y + 's';
        } else if (d === 0 && h === 0 && m === 0) {
          this.remainingSessionTime = s + 's';
        } else {
          this.remainingSessionTime = d + 'd ' + h + 'h';
        }
        if (this.count <= 0) {
          clearInterval(this.interval);
          this.isLogout = true;
          this.logout('timeout');
        } else {
          let currentTime = this.coreService.convertTimeToLocalTZ(this.preferences, new Date()).format('HH:mm:ss');
          if (currentTime === '00:00:00' || currentTime === '00:00:01' || currentTime === '00:00:02') {
            this.dataService.refreshUI('reload');
          }
        }
      }
      this.openStepGuideModal();
      this.cdr.markForCheck();
    }, 3000);
  }

  private setUserPreferences(preferences: any, configObj: any, reload: boolean): void {
    if (!sessionStorage['preferences']) {
      this.getDefaultPreferences(preferences);
      configObj.profileItem = JSON.stringify(preferences);
      sessionStorage['preferences'] = configObj.profileItem;
      if (this.schedulerIds.selected) {
        this.coreService.post('profile/prefs/store', configObj).subscribe((res: any) => {
          if (reload) {
            this.reloadThemeAndLang(preferences);
            this.dataService.resetProfileSetting.next(true);
          }
        });
      }
    }
    if (reload) {
      this.dataService.refreshUI('reload');
    }
    this.isProfileLoaded = false;
  }

  private getDefaultPreferences(preferences): void {
    const timezone = this.coreService.getTimeZone();
    if (timezone) {
      preferences.zone = timezone;
    }
    preferences.locale = 'en';
    preferences.dateFormat = 'DD.MM.YYYY HH:mm:ss';
    preferences.maxRecords = 5000;
    preferences.maxAuditLogRecords = 5000;
    preferences.maxNotificationRecords = 5000;
    preferences.maxOrderRecords = 5000;
    preferences.maxDailyPlanRecords = 5000;
    preferences.maxWorkflowRecords = 5000;
    preferences.maxFileTransferRecords = 5000;
    preferences.maxLockRecords = 5000;
    preferences.maxBoardRecords = 5000;
    preferences.maxHistoryPerOrder = 10;
    preferences.maxHistoryPerTask = 10;
    preferences.maxAuditLogPerObject = 10;
    preferences.maxFavoriteEntries = 10;
    preferences.dependencyNoticeLimit = 10;
    preferences.tabSize = 4;
    preferences.maxEntryPerPage = '1000';
    preferences.entryPerPage = '25';
    preferences.isNewWindow = 'newWindow';
    preferences.isDocNewWindow = 'newWindow';
    preferences.isXSDNewWindow = 'newWindow';
    preferences.pageView = 'list';
    preferences.orderOverviewPageView = 'list';
    preferences.theme = 'light';
    preferences.headerColor = '';
    preferences.historyTab = 'order';
    preferences.expandOption = 'both';
    preferences.currentController = true;
    preferences.includeDependencies = 'enforced';
    preferences.showHelpPages = true;
    preferences.showVideoHelpPages = true;
    preferences.showMoreOptions = false;
    preferences.showGlossary = true;
    preferences.logTimezone = true;
    preferences.workflowLayoutMode = 'indented';
    preferences.orientation = 'north';
    preferences.interRankCellSpacing = '100';
    preferences.intraCellSpacing = '100';
    preferences.edgeRounded = true;
    preferences.enableTagging = false;
    preferences.numOfLogLines = 7000;
    preferences.numOfNextLogLines = 1000;
    preferences.magnetWindow = 3;
    preferences.magnetAutoStates = [];
    preferences.magnetAutoIncludeChildren = false;
    preferences.orderStateColors = [
      {
        "state": "pending",
        "color": "#ffff00"
      },
      {
        "state": "scheduled",
        "color": "#efcc00"
      },
      {
        "state": "inProgress",
        "color": "#a3c6ea"
      },
      {
        "state": "running",
        "color": "#52c41a"
      },
      {
        "state": "suspended",
        "color": "#FF8000"
      },
      {
        "state": "finished",
        "color": "#1591d4"
      },
      {
        "state": "prompting",
        "color": "#90EE90"
      },
      {
        "state": "waiting",
        "color": "#b3b300"
      },
      {
        "state": "blocked",
        "color": "#a500a5"
      },
      {
        "state": "failed",
        "color": "#dc143c"
      },
      {
        "state": "planned",
        "color": "#696969"
      },
      {
        "state": "light-yellow",
        "color": "#ffff00"
      },
      {
        "state": "light-orange",
        "color": "#FFA640"
      }
    ]

    preferences.tooltipDelay = 0.2;
    if (sessionStorage['$SOS$FORCELOGING'] === 'true' || sessionStorage['$SOS$FORCELOGING'] === true) {
      preferences.auditLog = true;
    }
  }

  private setUserObject(preferences: any, conf: any, configObj: any): void {
    if (conf.profileItem) {
      const data = JSON.parse(conf.profileItem);
      if (sessionStorage['$SOS$FORCELOGING'] === 'true' || sessionStorage['$SOS$FORCELOGING'] === true) {
        data.auditLog = true;
      }
      if (!data.maxNotificationRecords) {
        data.maxNotificationRecords = 5000;
      }
      if (!data.maxOrderRecords) {
        data.maxOrderRecords = 5000;
      }
      if (!data.maxDailyPlanRecords) {
        data.maxDailyPlanRecords = 5000;
      }
      if (!data.maxWorkflowRecords) {
        data.maxWorkflowRecords = 5000;
      }
      if (!data.maxFileTransferRecords) {
        data.maxFileTransferRecords = 5000;
      }
      if (!data.maxLockRecords) {
        data.maxLockRecords = 5000;
      }
      if (!data.maxBoardRecords) {
        data.maxBoardRecords = 5000;
      }
      if (!data.maxFavoriteEntries) {
        data.maxFavoriteEntries = 10;
      }
      if (!data.dependencyNoticeLimit) {
        data.dependencyNoticeLimit = 10;
      }
      if (!data.tabSize) {
        data.tabSize = 4;
      }
      if (!data.workflowLayoutMode) {
        data.workflowLayoutMode = 'indented';
      }
      if (!data.orientation) {
        data.orientation = 'north';
      }
      if (!data.interRankCellSpacing) {
        data.interRankCellSpacing = '100';
      }
      if (!data.intraCellSpacing) {
        data.intraCellSpacing = '100';
      }
      if (data.edgeRounded == undefined) {
        data.edgeRounded = true;
      }

      if (data.showHelpPages === undefined) {
        data.showHelpPages = true;
      }
      if (data.showVideoHelpPages === undefined) {
        data.showVideoHelpPages = true;
      }
      if (data.showMoreOptions === undefined) {
        data.showMoreOptions = true;
      }
      if (data.enableTagging === undefined) {
        data.enableTagging = false;
      }
      if (data.showGlossary === undefined) {
        data.showGlossary = true;
      }
      if (data.numOfLogLines === undefined) {
        data.numOfLogLines = 7000;
      }
      if (data.numOfNextLogLines === undefined) {
        data.numOfNextLogLines = 1000;
      }
      if (data.magnetWindow === undefined) {
        data.magnetWindow = 3;
      }
      if (!Array.isArray(data.magnetAutoStates)) {
        data.magnetAutoStates = [];
      }
      if (data.magnetAutoIncludeChildren === undefined) {
        data.magnetAutoIncludeChildren = false;
      }
      // Migration: showTooltipInfo (old boolean) → tooltipDelay (new numeric)
      if (data.showTooltipInfo === true && data.tooltipDelay === undefined) {
        data.tooltipDelay = -1;
      }
      if (data.tooltipDelay === undefined || data.tooltipDelay === null) {
        data.tooltipDelay = 0.2;
      }
      if (!data.orderOverviewPageView) {
        data.orderOverviewPageView = 'list';
      }
      if (!data.includeDependencies) {
        data.includeDependencies = 'enforced';
      }
      if(data.orderStateColors) {
        data.orderStateColors.forEach(item => {
          if (item.state === 'finished' && item.color === '#1171a6') {
            item.color = '#1591d4';
          }
          if (item.state === 'prompting' && item.color === '#f37891') {
            item.color = '#90EE90';
          }
        });
      }
      sessionStorage['preferences'] = JSON.stringify(data);
      this.reloadThemeAndLang(preferences);
    } else {
      this.setUserPreferences(preferences, configObj, false);
    }
  }

  private getUserProfileConfiguration(id: string, user: string, reload: boolean): void {
    if (id) {
      const configObj = {
        controllerId: id,
        accountName: user
      };
      const preferences: any = {};
      this.coreService.post('profile/prefs', configObj).subscribe({
        next: (res: any) => {
          if (res.profileItem) {
            this.setUserObject(preferences, res, configObj);
            if (reload) {
              this.dataService.refreshUI('reload');
            }
          } else {
            this.setUserPreferences(preferences, configObj, true);
          }
        }, error: () => this.setUserPreferences(preferences, configObj, reload)
      });
    }
  }

  private loadSettingConfiguration(): void {
    if (this.authService.currentUserData && this.schedulerIds.selected) {
      const configObj = {
        controllerId: this.schedulerIds.selected,
        account: this.authService.currentUserData,
        configurationType: 'SETTING'
      };
      if (!sessionStorage['settingId']) {
        sessionStorage['settingId'] = 0;
      }
      this.coreService.post('configurations', configObj).subscribe((res1: any) => {
        if (res1.configurations && res1.configurations.length > 0) {
          sessionStorage['settingId'] = res1.configurations[0].id;
          sessionStorage['clientLogFilter'] = res1.configurations[0].configurationItem;
        } else {
          const clientLogFilter = {
            status: ['info', 'debug', 'error', 'warn'],
            isEnable: false
          };
          sessionStorage['clientLogFilter'] = JSON.stringify(clientLogFilter);
          this.saveSettingConf(true);
        }
      });
    }
  }

  private saveSettingConf(flag: boolean): void {
    if ((sessionStorage['settingId'] || flag) && this.authService.currentUserData) {
      const configObj = {
        controllerId: this.schedulerIds.selected,
        account: this.authService.currentUserData,
        configurationType: 'SETTING',
        id: flag ? 0 : parseInt(sessionStorage['settingId'], 10),
        configurationItem: sessionStorage['clientLogFilter']
      };
      this.coreService.post('configuration/save', configObj).subscribe((res: any) => {
        sessionStorage['settingId'] = res.id;
      });
    }
  }

  private reloadUI(): void {
    this.child.reloadSettings();
    this.permission = this.authService.permission ? JSON.parse(this.authService.permission) : {};
    this.getUserProfileConfiguration(this.schedulerIds.selected, this.authService.currentUserData, true);
    this.loadSettingConfiguration();
  }

  private openStepGuideModal(): void {
    if (!this.isPopupOpen) {
      if (this.router.url && !(this.router.url.match(/dashboard/) || this.router.url.match(/configuration\/inventory/))) {
        return;
      }
      this.isPopupOpen = true;
      // breaking changes are announced to existing users only: first-time users with welcome flags false get a new setup
      if ((sessionStorage['welcomeDoNotRemindMe'] && sessionStorage['welcomeDoNotRemindMe'] == 'true')
        || (sessionStorage['welcomeGotIt'] && sessionStorage['welcomeGotIt'] == 'true')) {
        this.openBreakingChangesModal();
        return;
      }
      const date = localStorage.getItem('$SOS$REMINDMEAFTER');
      if (date) {
        if (parseInt(date, 10) > new Date().getTime()) {
          this.checkSigningCertificateExpiration();
          return;
        }
      }
      const modal = this.modal.create({
        nzTitle: undefined,
        nzContent: StepGuideComponent,
        nzClassName: 'w-620',
        nzFooter: null,
        nzAutofocus: null,
        nzClosable: false,
        nzMaskClosable: false
      });
      modal.afterClose.subscribe(result => {
        if (result === 'REMINDMELATER') {
          localStorage.setItem('$SOS$REMINDMEAFTER', LayoutComponent.getRemindMeAfter());
        } else {
          localStorage.removeItem('$SOS$REMINDMEAFTER');
          if (this.permission.joc && this.permission.joc.administration.settings.manage) {
            this.storeGlobalConfig();
          }
        }
        this.checkSigningCertificateExpiration();
      });
    }
  }

  private static getRemindMeAfter(): string {
    return (new Date().setDate(new Date().getDate() + 1)).toString();
  }

  private openBreakingChangesModal(): void {
    const date = localStorage.getItem('$SOS$BREAKINGCHANGESREMINDMEAFTER');
    if (date) {
      if (parseInt(date, 10) > new Date().getTime()) {
        this.checkSigningCertificateExpiration();
        return;
      }
    }
    forkJoin([
      this.coreService.get('version.json'),
      this.coreService.get(BREAKING_CHANGES_URL + '?v=' + new Date().getTime())
    ]).subscribe({
      next: ([versionData, breakingChangesData]) => {
        const release = getRelease(versionData?.version);
        if (!release) {
          this.checkSigningCertificateExpiration();
          return;
        }
        getBreakingChangesGotIt(this.coreService, (acknowledgedRelease: string) => {
          // permissions are loaded from authentication/joc_cockpit_permissions by getPermissions()
          const permission = this.permission || JSON.parse(this.authService.permission || '{}');
          const changes = parseBreakingChanges(breakingChangesData).filter(change => isBreakingChangeForUpgrade(change, acknowledgedRelease, release)
            && change.permissions.some(path => hasBreakingChangePermission(permission, path)));
          if (changes.length > 0) {
            this.showBreakingChanges(release, changes);
          } else {
            this.checkSigningCertificateExpiration();
          }
        });
      }, error: () => {
        this.checkSigningCertificateExpiration();
      }
    });
  }

  private showBreakingChanges(release: string, changes: BreakingChange[]): void {
    this.modal.create({
      nzTitle: undefined,
      nzContent: BreakingChangesComponent,
      nzClassName: 'w-760',
      nzData: {
        version: release,
        changes
      },
      nzFooter: null,
      nzAutofocus: null,
      nzClosable: false,
      nzMaskClosable: false
    }).afterClose.subscribe(result => {
      if (result === 'REMINDMELATER') {
        localStorage.setItem('$SOS$BREAKINGCHANGESREMINDMEAFTER', LayoutComponent.getRemindMeAfter());
      } else {
        localStorage.removeItem('$SOS$BREAKINGCHANGESREMINDMEAFTER');
        if (result === 'GOTIT' && this.permission.joc && this.permission.joc.administration.settings.manage) {
          this.storeBreakingChangesGotIt(release);
        }
      }
      this.checkSigningCertificateExpiration();
    });
  }

  private checkSigningCertificateExpiration(): void {
    if (this.isSigningCertificateChecked) {
      return;
    }
    this.isSigningCertificateChecked = true;
    const account = this.authService.currentUserData;
    const permission = this.permission || JSON.parse(this.authService.permission || '{}');
    if (!isSigningCertificateOwner(sessionStorage['securityLevel'], account, sessionStorage['defaultProfile'], permission)) {
      return;
    }
    const date = localStorage.getItem(getSigningCertificateRemindMeAfterKey(account));
    if (date) {
      if (parseInt(date, 10) > new Date().getTime()) {
        return;
      }
    }
    this.coreService.post('profile/key', {}).subscribe({
      next: (key: any) => {
        if (!key || !key.validUntil) {
          return;
        }
        const certificateId = getSigningCertificateId(key);
        const preferences = sessionStorage['preferences'] ? JSON.parse(sessionStorage['preferences']) : this.preferences;
        if (preferences.signingCertificateGotIt === certificateId) {
          return;
        }
        const remainingDays = getRemainingDays(key.validUntil);
        if (isNaN(remainingDays)) {
          return;
        }
        if (remainingDays <= getSigningCertificateExpiration(sessionStorage['signingCertificateExpiration'])) {
          this.showSigningCertificateExpiration(key, remainingDays, certificateId);
        }
      }, error: () => {
      }
    });
  }

  private showSigningCertificateExpiration(key: any, remainingDays: number, certificateId: string): void {
    const remindMeAfterKey = getSigningCertificateRemindMeAfterKey(this.authService.currentUserData);
    this.modal.create({
      nzTitle: undefined,
      nzContent: SigningCertificateExpirationComponent,
      nzClassName: 'w-760',
      nzData: {
        expired: remainingDays < 0,
        remainingDays,
        subject: key.subject || key.keyID,
        issuer: key.issuer,
        notBefore: key.notBefore ? this.coreService.stringToDate(this.preferences, key.notBefore) : '',
        notAfter: this.coreService.stringToDate(this.preferences, key.validUntil),
        fingerprintSHA256: key.fingerprintSHA256,
        fingerprintSHA1: key.fingerprintSHA1
      },
      nzFooter: null,
      nzAutofocus: null,
      nzClosable: false,
      nzMaskClosable: false
    }).afterClose.subscribe(result => {
      if (result === 'REMINDMELATER') {
        localStorage.setItem(remindMeAfterKey, LayoutComponent.getRemindMeAfter());
      } else {
        localStorage.removeItem(remindMeAfterKey);
        if (result === 'GOTIT') {
          this.storeSigningCertificateGotIt(certificateId);
        }
      }
    });
  }

  private storeSigningCertificateGotIt(certificateId: string): void {
    const preferences = sessionStorage['preferences'] ? JSON.parse(sessionStorage['preferences']) : this.preferences;
    preferences.signingCertificateGotIt = certificateId;
    this.preferences.signingCertificateGotIt = certificateId;
    const configObj = {
      controllerId: this.schedulerIds.selected,
      accountName: this.authService.currentUserData,
      profileItem: JSON.stringify(preferences)
    };
    sessionStorage['preferences'] = configObj.profileItem;
    this.coreService.post('profile/prefs/store', configObj).subscribe();
  }

  private storeBreakingChangesGotIt(release: string): void {
    this.coreService.post('configurations', {configurationType: 'GLOBALS'}).subscribe((res) => {
      let configuration: any = {};
      if (res.configurations[0]) {
        configuration = res.configurations[0];
        configuration.configurationItem = JSON.parse(res.configurations[0].configurationItem);
      } else {
        configuration.configurationItem = JSON.parse(res.defaultGlobals);
      }
      if (!configuration.configurationItem.user) {
        configuration.configurationItem.user = {};
      }
      if (!configuration.configurationItem.user.breaking_changes_got_it) {
        configuration.configurationItem.user.breaking_changes_got_it = {type: 'STRING'};
      }
      const acknowledgedRelease = getRelease(configuration.configurationItem.user.breaking_changes_got_it.value);
      if (acknowledgedRelease && compareReleases(acknowledgedRelease, release) >= 0) {
        sessionStorage['breakingChangesGotIt'] = acknowledgedRelease;
        return;
      }
      const value = release;
      configuration.configurationItem.user.breaking_changes_got_it.value = value;
      const request: any = {
        id: configuration.id || 0,
        configurationType: 'GLOBALS',
        configurationItem: JSON.stringify(configuration.configurationItem)
      };
      if (sessionStorage['$SOS$FORCELOGING'] === 'true') {
        this.translate.get('auditLog.message.defaultAuditLog').subscribe(translatedValue => {
          request.auditLog = {comment: translatedValue};
        });
      }
      this.coreService.post('configuration/save', request).subscribe(() => {
        sessionStorage['breakingChangesGotIt'] = value;
      });
    });
  }

  private storeGlobalConfig(): void {
    forkJoin([
      this.coreService.post('configurations', {configurationType: 'GLOBALS'}),
      this.coreService.get('version.json').pipe(catchError(() => of(null)))
    ]).subscribe(([res, versionData]) => {
      let configuration: any = {};
      if (res.configurations[0]) {
        configuration = res.configurations[0];
        configuration.configurationItem = JSON.parse(res.configurations[0].configurationItem);
      } else {
        configuration.configurationItem = JSON.parse(res.defaultGlobals);
      }
      if (!configuration.configurationItem.user) {
        configuration.configurationItem.user = {};
      }
      if (!configuration.configurationItem.user.welcome_got_it) {
        configuration.configurationItem.user.welcome_got_it = {type: 'BOOLEAN'};
        configuration.configurationItem.user.welcome_do_not_remind_me = {type: 'BOOLEAN'};
      }
      configuration.configurationItem.user.welcome_got_it.value = true;
      configuration.configurationItem.user.welcome_do_not_remind_me.value = true;
      const release = getRelease(versionData?.version);
      let breakingChangesGotIt = '';
      if (release && !getRelease(configuration.configurationItem.user.breaking_changes_got_it?.value)) {
        if (!configuration.configurationItem.user.breaking_changes_got_it) {
          configuration.configurationItem.user.breaking_changes_got_it = {type: 'STRING'};
        }
        configuration.configurationItem.user.breaking_changes_got_it.value = release;
        breakingChangesGotIt = release;
      }
      const request: any = {
        id: configuration.id || 0,
        configurationType: 'GLOBALS',
        configurationItem: JSON.stringify(configuration.configurationItem)
      };
      if (sessionStorage['$SOS$FORCELOGING'] === 'true') {
        this.translate.get('auditLog.message.defaultAuditLog').subscribe(translatedValue => {
          request.auditLog = {comment: translatedValue};
        });
      }
      this.coreService.post('configuration/save', request).subscribe(() => {
        sessionStorage['welcomeDoNotRemindMe'] = true;
        sessionStorage['welcomeGotIt'] = true;
        if (breakingChangesGotIt) {
          sessionStorage['breakingChangesGotIt'] = breakingChangesGotIt;
        }
      });
    });
  }

  hideDownloadPanel(flag: boolean): void {
    $('#download-panel').toggle('animate__fadeOutDown');

    setTimeout(() => {
      if (flag) {
        $('.download-bar-hide').removeClass('opacity0').addClass('fadeIn');
      } else {
        $('.download-bar-hide').addClass('opacity0').removeClass('fadeIn');
      }
    }, 0);
  }
}
