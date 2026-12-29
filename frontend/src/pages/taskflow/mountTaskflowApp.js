import { openChecklistView, requestChecklist, TASK_CHECKLIST_OPEN_EVENT } from './checklist/checklistBus';
import { NAV_ICONS, tfIcon } from './navIcons';
import { showConfirm } from '../../lib/confirmDialog';
import { openVerifyRatingModal, ratingStarsText, ratingStarsHtml, RATING_QUESTIONS } from './ratingModal';
import {
  buildLeaveWhatsAppMessage,
  daysInMonth,
  localYmd,
  whatsAppShareUrl,
} from '../site/leaveWhatsAppMessage';
import { sanitizeStorageKey, uploadViaApi } from '../../lib/ensureBucket';
import { supabase } from '../../lib/supabase';
import { leaveTaskWindowHasStarted } from '../../lib/leaveWindow';
import { isChristmasSeason } from '../../lib/christmasSeason';
import { hasActiveVerifierGrant, verifierGrantWorkDueDate } from './employeeOverdueHistory';
import { formatFmsDelay, formatFmsHoursAndMinutes, formatFmsLeadTime } from './fmsTimeFormat';
import { fmsEmployeeWorkOverlapsRange } from './fmsEmployeeHours';
import { isSitePortalOnlyStaff } from '../../lib/api';

  /**
   * Adapted from backend/legacy/app.js for React (no iframe).
   * Call mountTaskflowApp() once after TaskflowDom is in the document.
   * Login UI is owned by React AuthContext.
   */
  const API_BASE = '/api';

  let _onLogout = null;
  let _listenersBound = false;
  let _sidebarResizeHandler = null;
  let _christmasSeasonHandler = null;
  let _myLeaveRows = [];
  let _myLeaveHoldSignature = '';
  let _leaveHoldTransitionTimer = null;
  let _enterApp = null;
  let _cpTextToggleBound = false;
  let els = {};
  let state = {
    token: null,
    user: null,
    master: { departments: [], projects: [], taskProjects: [], taskTypes: [], employees: [] },
    activeView: null,
    pendingTaskId: null,
    pendingVerifierId: null,
    pendingLeaveId: null
  };

  function collectEls() {
    return {
      loginScreen: document.getElementById('loginScreen'),
      appScreen: document.getElementById('appScreen'),
      loginForm: document.getElementById('loginForm'),
      loginError: document.getElementById('loginError'),
      loginBtn: document.getElementById('loginBtn'),
      togglePassword: document.getElementById('togglePassword'),
      passwordInput: document.getElementById('password'),
      userName: document.getElementById('userName'),
      userRoleTag: document.getElementById('userRoleTag'),
      logoutBtn: document.getElementById('logoutBtn'),
      menuToggle: document.getElementById('menuToggle'),
      sidebar: document.getElementById('sidebar'),
      sidebarOverlay: document.getElementById('sidebarOverlay'),
      navList: document.getElementById('navList'),
      addTaskForm: document.getElementById('addTaskForm'),
      addTaskMsg: document.getElementById('addTaskMsg'),
      fDepartment: document.getElementById('f-department'),
      fEmployee: document.getElementById('f-employee'),
      fProject: document.getElementById('f-project'),
      fTaskType: document.getElementById('f-tasktype'),
      filterDepartment: document.getElementById('filter-department'),
      filterSite: document.getElementById('filter-site'),
      filterEmployee: document.getElementById('filter-employee'),
      filterStatus: document.getElementById('filter-status'),
      clearAllFilters: document.getElementById('clearAllFilters'),
      allTasksList: document.getElementById('allTasksList'),
      filterCreatedFrom: document.getElementById('filter-created-from'),
      filterCreatedTo: document.getElementById('filter-created-to'),
      dateRangeCount: document.getElementById('dateRangeCount'),
      myTasksList: document.getElementById('myTasksList'),
      myTasksTableBody: document.getElementById('myTasksTableBody'),
      employeesTableBody: document.getElementById('employeesTableBody'),
      employeesCards: document.getElementById('employeesCards'),
      empFilterQ: document.getElementById('emp-filter-q'),
      empFilterDepartment: document.getElementById('emp-filter-department'),
      empFilterStatus: document.getElementById('emp-filter-status'),
      clearEmpFilters: document.getElementById('clearEmpFilters'),
      empFilterCount: document.getElementById('empFilterCount'),
      openAddEmployee: document.getElementById('openAddEmployee'),
      employeeModal: document.getElementById('employeeModal'),
      employeeForm: document.getElementById('employeeForm'),
      employeeFormMsg: document.getElementById('employeeFormMsg'),
      empDepartment: document.getElementById('emp-department'),
      closeEmployeeModal: document.getElementById('closeEmployeeModal'),
      cancelEmployeeModal: document.getElementById('cancelEmployeeModal'),
      empReportingHead: document.getElementById('emp-reporting-head'),
      empSite: document.getElementById('emp-site'),
      credsModal: document.getElementById('credsModal'),
      credsUsername: document.getElementById('credsUsername'),
      credsPassword: document.getElementById('credsPassword'),
      closeCredsModal: document.getElementById('closeCredsModal'),
      closeCredsModalBtn: document.getElementById('closeCredsModalBtn'),
      editEmployeeModal: document.getElementById('editEmployeeModal'),
      editEmployeeForm: document.getElementById('editEmployeeForm'),
      editEmployeeFormMsg: document.getElementById('editEmployeeFormMsg'),
      closeEditEmployeeModal: document.getElementById('closeEditEmployeeModal'),
      cancelEditEmployeeModal: document.getElementById('cancelEditEmployeeModal'),
      editEmpId: document.getElementById('edit-emp-id'),
      editEmpFullname: document.getElementById('edit-emp-fullname'),
      editEmpDepartment: document.getElementById('edit-emp-department'),
      editEmpDesignation: document.getElementById('edit-emp-designation'),
      editEmpRole: document.getElementById('edit-emp-role'),
      editEmpReportingHead: document.getElementById('edit-emp-reporting-head'),
      editEmpSite: document.getElementById('edit-emp-site'),
      editEmpStatusToggle: document.getElementById('edit-emp-status-toggle'),
      editEmpPassword: document.getElementById('edit-emp-password'),
      toggleEditPassword: document.getElementById('toggleEditPassword'),
      hierarchyTreeContainer: document.getElementById('hierarchyTreeContainer'),
      permissionsTableBody: document.getElementById('permissionsTableBody'),
      allTasksCards: document.getElementById('allTasksCards'),
      overdueTasksList: document.getElementById('overdueTasksList'),
      overdueTasksCards: document.getElementById('overdueTasksCards'),
      overdueExtendModal: document.getElementById('overdueExtendModal'),
      overdueExtendForm: document.getElementById('overdueExtendForm'),
      overdueExtendDate: document.getElementById('overdue-extend-date'),
      overdueExtendReason: document.getElementById('overdue-extend-reason'),
      overdueExtendFormMsg: document.getElementById('overdueExtendFormMsg'),
      closeOverdueExtendModal: document.getElementById('closeOverdueExtendModal'),
      cancelOverdueExtendModal: document.getElementById('cancelOverdueExtendModal'),
      overdueDrawerBackdrop: document.getElementById('overdueDrawerBackdrop'),
      closeOverdueDrawer: document.getElementById('closeOverdueDrawer'),
      overdueTabToday: document.getElementById('overdueTabToday'),
      overdueTabPending: document.getElementById('overdueTabPending'),
      overdueTabTodayCount: document.getElementById('overdueTabTodayCount'),
      overdueTabPendingCount: document.getElementById('overdueTabPendingCount'),
      overdueDrawerBody: document.getElementById('overdueDrawerBody'),
      overdueFilterEmployee: document.getElementById('overdue-filter-employee'),
      clearOverdueFilters: document.getElementById('clearOverdueFilters'),
      departmentsTableBody: document.getElementById('departmentsTableBody'),
      addDepartmentForm: document.getElementById('addDepartmentForm'),
      addDepartmentMsg: document.getElementById('addDepartmentMsg'),
      taskTypesTableBody: document.getElementById('taskTypesTableBody'),
      addTaskTypeForm: document.getElementById('addTaskTypeForm'),
      addTaskTypeMsg: document.getElementById('addTaskTypeMsg'),
      verificationsList: document.getElementById('verificationsList'),
      verificationsTableBody: document.getElementById('verificationsTableBody'),
      verifyModal: document.getElementById('verifyModal'),
      verifyForm: document.getElementById('verifyForm'),
      verifyFormMsg: document.getElementById('verifyFormMsg'),
      verifyPerson: document.getElementById('verify-person'),
      closeVerifyModal: document.getElementById('closeVerifyModal'),
      cancelVerifyModal: document.getElementById('cancelVerifyModal'),
      forwardVerifyModal: document.getElementById('forwardVerifyModal'),
      forwardVerifyForm: document.getElementById('forwardVerifyForm'),
      forwardVerifyFormMsg: document.getElementById('forwardVerifyFormMsg'),
      forwardVerifyPerson: document.getElementById('forward-verify-person'),
      forwardVerifyHint: document.getElementById('forwardVerifyHint'),
      closeForwardVerifyModal: document.getElementById('closeForwardVerifyModal'),
      cancelForwardVerifyModal: document.getElementById('cancelForwardVerifyModal'),
      ticketsList: document.getElementById('ticketsList'),
      ticketsTableBody: document.getElementById('ticketsTableBody'),
      openRaiseTicket: document.getElementById('openRaiseTicket'),
      ticketModal: document.getElementById('ticketModal'),
      ticketForm: document.getElementById('ticketForm'),
      ticketFormMsg: document.getElementById('ticketFormMsg'),
      ticketDescription: document.getElementById('ticket-description'),
      closeTicketModal: document.getElementById('closeTicketModal'),
      cancelTicketModal: document.getElementById('cancelTicketModal'),
      myLeavesList: document.getElementById('myLeavesList'),
      myLeavesTableBody: document.getElementById('myLeavesTableBody'),
      openApplyLeave: document.getElementById('openApplyLeave'),
      leaveModal: document.getElementById('leaveModal'),
      leaveForm: document.getElementById('leaveForm'),
      leaveFormMsg: document.getElementById('leaveFormMsg'),
      leaveFrom: document.getElementById('leave-from'),
      leaveTo: document.getElementById('leave-to'),
      leaveHalfDay: document.getElementById('leave-halfday'),
      leaveReason: document.getElementById('leave-reason'),
      leaveBuddy: document.getElementById('leave-buddy'),
      closeLeaveModal: document.getElementById('closeLeaveModal'),
      cancelLeaveModal: document.getElementById('cancelLeaveModal'),
      leaveTaskActionsModal: document.getElementById('leaveTaskActionsModal'),
      leaveTaskActionsList: document.getElementById('leaveTaskActionsList'),
      leaveTaskActionsIntro: document.getElementById('leaveTaskActionsIntro'),
      leaveTaskActionsMsg: document.getElementById('leaveTaskActionsMsg'),
      closeLeaveTaskActionsModal: document.getElementById('closeLeaveTaskActionsModal'),
      skipLeaveTaskActions: document.getElementById('skipLeaveTaskActions'),
      submitLeaveTaskActions: document.getElementById('submitLeaveTaskActions'),
      leaveApprovalsList: document.getElementById('leaveApprovalsList'),
      leaveApprovalsTableBody: document.getElementById('leaveApprovalsTableBody'),
      buddyRequestsList: document.getElementById('buddyRequestsList'),
      buddyRequestsTableBody: document.getElementById('buddyRequestsTableBody'),
      leaveApprovalsStatusFilter: document.getElementById('leaveApprovalsStatusFilter'),
      rejectLeaveModal: document.getElementById('rejectLeaveModal'),
      rejectLeaveForm: document.getElementById('rejectLeaveForm'),
      rejectLeaveFormMsg: document.getElementById('rejectLeaveFormMsg'),
      rejectLeaveReason: document.getElementById('reject-leave-reason'),
      closeRejectLeaveModal: document.getElementById('closeRejectLeaveModal'),
      cancelRejectLeaveModal: document.getElementById('cancelRejectLeaveModal'),
      leaveCoverModal: document.getElementById('leaveCoverModal'),
      leaveCoverList: document.getElementById('leaveCoverList'),
      leaveCoverIntro: document.getElementById('leaveCoverIntro'),
      leaveCoverFormMsg: document.getElementById('leaveCoverFormMsg'),
      closeLeaveCoverModal: document.getElementById('closeLeaveCoverModal'),
      laterLeaveCoverModal: document.getElementById('laterLeaveCoverModal'),
      correctionsList: document.getElementById('correctionsList'),
      correctionsTableBody: document.getElementById('correctionsTableBody'),
      correctionModal: document.getElementById('correctionModal'),
      correctionForm: document.getElementById('correctionForm'),
      correctionFormMsg: document.getElementById('correctionFormMsg'),
      correctionNote: document.getElementById('correction-note'),
      closeCorrectionModal: document.getElementById('closeCorrectionModal'),
      cancelCorrectionModal: document.getElementById('cancelCorrectionModal'),
      corrStartRecord: document.getElementById('corrStartRecord'),
      corrStopRecord: document.getElementById('corrStopRecord'),
      corrRecordStatus: document.getElementById('corrRecordStatus'),
      corrVoicePlayback: document.getElementById('corrVoicePlayback'),
      resendVerifyModal: document.getElementById('resendVerifyModal'),
      resendVerifyForm: document.getElementById('resendVerifyForm'),
      resendVerifyFormMsg: document.getElementById('resendVerifyFormMsg'),
      resendVerifierName: document.getElementById('resendVerifierName'),
      resendFiles: document.getElementById('resend-files'),
      closeResendVerifyModal: document.getElementById('closeResendVerifyModal'),
      cancelResendVerifyModal: document.getElementById('cancelResendVerifyModal'),
      verifyFiles: document.getElementById('verify-files'),
      rescheduleModal: document.getElementById('rescheduleModal'),
      rescheduleForm: document.getElementById('rescheduleForm'),
      rescheduleFormMsg: document.getElementById('rescheduleFormMsg'),
      rescheduleDate: document.getElementById('reschedule-date'),
      rescheduleAdditionalHours: document.getElementById('reschedule-additional-hours'),
      rescheduleReason: document.getElementById('reschedule-reason'),
      closeRescheduleModal: document.getElementById('closeRescheduleModal'),
      cancelRescheduleModal: document.getElementById('cancelRescheduleModal'),
      reschedRequestModal: document.getElementById('reschedRequestModal'),
      reschedRequestForm: document.getElementById('reschedRequestForm'),
      reschedRequestFormMsg: document.getElementById('reschedRequestFormMsg'),
      reschedreqDate: document.getElementById('reschedreq-date'),
      reschedreqAdditionalHours: document.getElementById('reschedreq-additional-hours'),
      reschedreqReason: document.getElementById('reschedreq-reason'),
      closeReschedRequestModal: document.getElementById('closeReschedRequestModal'),
      cancelReschedRequestModal: document.getElementById('cancelReschedRequestModal'),
      reassignModal: document.getElementById('reassignModal'),
      reassignForm: document.getElementById('reassignForm'),
      reassignFormMsg: document.getElementById('reassignFormMsg'),
      reassignEmployee: document.getElementById('reassign-employee'),
      closeReassignModal: document.getElementById('closeReassignModal'),
      cancelReassignModal: document.getElementById('cancelReassignModal'),
      sitesTableBody: document.getElementById('sitesTableBody'),
      siteFilterQ: document.getElementById('site-filter-q'),
      siteFilterType: document.getElementById('site-filter-type'),
      siteFilterStatus: document.getElementById('site-filter-status'),
      clearSiteFilters: document.getElementById('clearSiteFilters'),
      siteFilterCount: document.getElementById('siteFilterCount'),
      openAddSite: document.getElementById('openAddSite'),
      openSiteDeliverables: document.getElementById('openSiteDeliverables'),
      siteDeliverablesModal: document.getElementById('siteDeliverablesModal'),
      siteDeliverablesForm: document.getElementById('siteDeliverablesForm'),
      siteDeliverablesNames: document.getElementById('siteDeliverablesNames'),
      siteDeliverablesFormMsg: document.getElementById('siteDeliverablesFormMsg'),
      siteDeliverablesList: document.getElementById('siteDeliverablesList'),
      siteModal: document.getElementById('siteModal'),
      siteForm: document.getElementById('siteForm'),
      siteFormMsg: document.getElementById('siteFormMsg'),
      closeSiteModal: document.getElementById('closeSiteModal'),
      cancelSiteModal: document.getElementById('cancelSiteModal'),
      siteEngineer: document.getElementById('site-engineer'),
      siteCoordinator: document.getElementById('site-coordinator'),
      siteIncharge: document.getElementById('site-incharge'),
      siteBackOfficeResponsible: document.getElementById('site-back-office-responsible'),
      siteProjectOfficeHead: document.getElementById('site-project-office-head'),
      sitePc: document.getElementById('site-pc'),
      siteModalTitle: document.getElementById('siteModalTitle'),
      siteFormSubmit: document.getElementById('siteFormSubmit'),
      siteEditId: document.getElementById('site-edit-id'),
      clientsTableBody: document.getElementById('clientsTableBody'),
      clientFilterQ: document.getElementById('client-filter-q'),
      clientFilterSite: document.getElementById('client-filter-site'),
      clientFilterStatus: document.getElementById('client-filter-status'),
      clearClientFilters: document.getElementById('clearClientFilters'),
      clientFilterCount: document.getElementById('clientFilterCount'),
      openAddClient: document.getElementById('openAddClient'),
      clientModal: document.getElementById('clientModal'),
      clientForm: document.getElementById('clientForm'),
      clientFormMsg: document.getElementById('clientFormMsg'),
      closeClientModal: document.getElementById('closeClientModal'),
      cancelClientModal: document.getElementById('cancelClientModal'),
      clientModalTitle: document.getElementById('clientModalTitle'),
      clientFormSubmit: document.getElementById('clientFormSubmit'),
      clientEditId: document.getElementById('client-edit-id'),
      clientFullname: document.getElementById('client-fullname'),
      clientSiteAssignments: document.getElementById('clientSiteAssignments'),
      addClientSiteRow: document.getElementById('addClientSiteRow'),
      clientCredsNote: document.getElementById('clientCredsNote'),
      toast: document.getElementById('toast')
    };
  }

  /**
   * @param {{ getToken?: () => string|null, getUser?: () => object|null, onLogout?: () => void }} [opts]
   */
  export async function mountTaskflowApp(opts = {}) {
    const { getToken, getUser, onLogout } = opts;
    _onLogout = onLogout || null;
    state.token = (typeof getToken === 'function' ? getToken() : null) || localStorage.getItem('tf_token') || null;
    try {
      state.user = (typeof getUser === 'function' ? getUser() : null) || JSON.parse(localStorage.getItem('tf_user') || 'null');
    } catch {
      state.user = null;
    }

    if (!state.token || !state.user?.id) {
      console.warn('[mountTaskflowApp] skipped — no authenticated user');
      return;
    }

    // Already on screen. Do not run enterApp again — that reloads Add Task
    // dropdowns and wipes department / employee / project / task type mid-form.
    if (_listenersBound && els.navList && els.navList.isConnected) {
      return;
    }
    _listenersBound = false;
    _enterApp = null;

    els = collectEls();
    if (!els.appScreen || !els.navList) {
      console.error('[mountTaskflowApp] TaskflowDom not in document yet', {
        appScreen: !!els.appScreen,
        navList: !!els.navList,
      });
      return;
    }

    let actionReminderHandled = false;
    const __tfReadyFns = [];


    /* els via collectEls() */

    /* state module-scoped */

    // ─── helpers ────────────────────────────────────────────────────────────────
    function showToast(message, type = '') {
      if (!els.toast) {
        console.log('[toast]', type, message);
        return;
      }
      els.toast.textContent = message;
      els.toast.className = `toast ${type}`;
      els.toast.hidden = false;
      clearTimeout(showToast._t);
      showToast._t = setTimeout(() => { els.toast.hidden = true; }, 3200);
    }

    function showCredsModal(username, password, { title, note } = {}) {
      const titleEl = document.getElementById('credsModalTitle');
      const noteEl = document.getElementById('credsModalNote');
      if (titleEl) titleEl.textContent = title || 'Login created ✅';
      if (noteEl) noteEl.textContent = note || "Share these login details — they won't be shown again.";
      els.credsUsername.textContent = username;
      els.credsPassword.textContent = password;
      els.credsModal.hidden = false;
    }
    


    function hideFormMsg(el) {
      if (el) el.hidden = true;
    }
    function showFormMsg(el, text) {
      if (!el) {
        showToast(text, 'error');
        return;
      }
      el.textContent = text;
      el.hidden = false;
    }

    async function api(path, { method = 'GET', body, isForm = false } = {}) {
      const headers = {};
      const tokenUsed = state.token || localStorage.getItem('tf_token') || '';
      if (tokenUsed) headers.Authorization = `Bearer ${tokenUsed}`;
      if (!isForm && body) headers['Content-Type'] = 'application/json';
      const res = await fetch(`${API_BASE}${path}`, {
        method, headers,
        cache: 'no-store',
        body: isForm ? body : (body ? JSON.stringify(body) : undefined)
      });

      // Sliding session: backend jab token expiry ke kareeb hota hai to naya
      // token bhej deta hai — usko silently swap kar do
      const newToken = res.headers.get('X-New-Token');
      if (newToken) {
        const current = localStorage.getItem('tf_token');
        if (!current || current === tokenUsed) {
          state.token = newToken;
          localStorage.setItem('tf_token', newToken);
        }
      }
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        // Login attempt ke liye backend ka asli message dikhao (e.g. "Invalid
        // username or password"), do not auto-logout — login has not succeeded yet.
        if (path === '/auth/login') {
          throw new Error(data.error || 'Invalid username or password');
        }
        const msg = String(data.error || data.message || '').toLowerCase();
        // Only hard-logout on proven JWT death — and only if token wasn't replaced by a newer login
        if (
          /session expired|invalid token|jwt malformed|jwt expired|token expired/i.test(msg) &&
          tokenUsed &&
          localStorage.getItem('tf_token') === tokenUsed
        ) {
          logout();
          throw new Error('Session expired, please log in again');
        }
        throw new Error(data.error || data.message || 'Request failed (401)');
      }
      if (!res.ok) {
        const err = new Error(data.message || data.error
          || (res.status === 413 ? 'File is too large to upload' : `Something went wrong (error ${res.status})`));
        err.status = res.status;
        err.data = data;
        throw err;
      }
      return data;
    }
    function sortByLabel(items, labelKey = 'name') {
      return [...(items || [])].sort((a, b) =>
        String(a?.[labelKey] ?? a ?? '').localeCompare(String(b?.[labelKey] ?? b ?? ''), undefined, { sensitivity: 'base' })
      );
    }

    function fillSelect(select, items, { placeholder, valueKey = 'id', labelKey = 'name', extraOption } = {}) {
      if (!select) return;
      const prev = select.value;
      select.innerHTML = '';
      if (placeholder) {
        const opt = document.createElement('option');
        opt.value = ''; opt.textContent = placeholder;
        select.appendChild(opt);
      }
      sortByLabel(items, labelKey).forEach((item) => {
        const opt = document.createElement('option');
        opt.value = item[valueKey]; opt.textContent = item[labelKey];
        select.appendChild(opt);
      });
      if (extraOption) {
        const opt = document.createElement('option');
        opt.value = extraOption.value; opt.textContent = extraOption.label;
        select.appendChild(opt);
      }
      if (prev && [...select.options].some((o) => o.value === prev)) select.value = prev;
    }

    function selectedValues(select) {
      return [...(select?.selectedOptions || [])].map((option) => option.value).filter(Boolean);
    }

    function fillMultiSelect(select, items, selectedIds = [], { valueKey = 'id', labelKey = 'full_name' } = {}) {
      if (!select) return;
      const selected = new Set(Array.isArray(selectedIds) ? selectedIds : [selectedIds]);
      const root = document.getElementById(`${select.id}-picker`);
      if (!root) return;
      const people = sortByLabel(items, labelKey).map((item) => ({
        id: String(item[valueKey] || ''),
        name: String(item[labelKey] || ''),
      })).filter((person) => person.id);

      select.replaceChildren();
      people.forEach((person) => {
        const option = document.createElement('option');
        option.value = person.id;
        option.textContent = person.name;
        option.selected = selected.has(person.id);
        select.appendChild(option);
      });

      root._selectedIds = selected;
      root.innerHTML = `
        <button type="button" class="ms-toggle" id="${root.id}-toggle"
          aria-expanded="false" aria-haspopup="dialog" aria-controls="${root.id}-panel"
          aria-labelledby="site-incharge-label" aria-required="true">
          <span class="ms-toggle-label is-placeholder" aria-live="polite"></span>
          <span class="ms-caret" aria-hidden="true">▾</span>
        </button>
        <div class="ms-panel" id="${root.id}-panel" role="dialog" aria-label="Select site engineers" hidden>
          <input type="search" class="ms-search" placeholder="Search site engineers…" autocomplete="off"
            aria-label="Search site engineers" />
          <div class="ms-list" role="group" aria-label="Site engineers"></div>
        </div>
        <div class="ms-chips" aria-label="Selected site engineers"></div>
      `;

      const toggle = root.querySelector('.ms-toggle');
      const label = root.querySelector('.ms-toggle-label');
      const panel = root.querySelector('.ms-panel');
      const search = root.querySelector('.ms-search');
      const list = root.querySelector('.ms-list');
      const chips = root.querySelector('.ms-chips');

      function dispatchChange() {
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }

      function syncUi() {
        const picked = people.filter((person) => selected.has(person.id));
        label.textContent = picked.length === 1
          ? picked[0].name
          : picked.length
            ? `${picked.length} site engineers selected`
            : root.dataset.placeholder;
        label.classList.toggle('is-placeholder', picked.length === 0);
        chips.replaceChildren();
        picked.forEach((person) => {
          const chip = document.createElement('span');
          chip.className = 'ms-chip';
          const name = document.createElement('span');
          name.textContent = person.name;
          name.title = person.name;
          const remove = document.createElement('button');
          remove.type = 'button';
          remove.textContent = '×';
          remove.setAttribute('aria-label', `Remove ${person.name}`);
          remove.addEventListener('click', () => {
            selected.delete(person.id);
            const option = [...select.options].find((item) => item.value === person.id);
            if (option) option.selected = false;
            renderList(search.value);
            syncUi();
            root.removeAttribute('data-invalid');
            dispatchChange();
          });
          chip.append(name, remove);
          chips.appendChild(chip);
        });
      }

      function renderList(filter = '') {
        const query = filter.trim().toLocaleLowerCase();
        const shown = people.filter((person) => !query || person.name.toLocaleLowerCase().includes(query));
        list.replaceChildren();
        if (!shown.length) {
          const empty = document.createElement('div');
          empty.className = 'ms-empty';
          empty.textContent = people.length ? 'No matching site engineers' : 'No site engineers available';
          list.appendChild(empty);
          return;
        }
        shown.forEach((person) => {
          const option = document.createElement('label');
          option.className = 'ms-option';
          const checkbox = document.createElement('input');
          checkbox.type = 'checkbox';
          checkbox.value = person.id;
          checkbox.checked = selected.has(person.id);
          const name = document.createElement('span');
          name.textContent = person.name;
          checkbox.addEventListener('change', () => {
            if (checkbox.checked) selected.add(person.id);
            else selected.delete(person.id);
            const nativeOption = [...select.options].find((item) => item.value === person.id);
            if (nativeOption) nativeOption.selected = checkbox.checked;
            syncUi();
            root.removeAttribute('data-invalid');
            dispatchChange();
          });
          option.append(checkbox, name);
          list.appendChild(option);
        });
      }

      function setOpen(open) {
        if (open) closeSiteMultiSelects(root);
        root.classList.toggle('open', open);
        panel.hidden = !open;
        toggle.setAttribute('aria-expanded', String(open));
        if (open) {
          search.value = '';
          renderList('');
          setTimeout(() => search.focus(), 0);
        }
      }

      toggle.addEventListener('click', () => setOpen(panel.hidden));
      search.addEventListener('input', () => renderList(search.value));
      search.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          setOpen(false);
          toggle.focus();
        }
      });

      renderList('');
      syncUi();
    }

    function parseEmployeeSites(emp) {
      const out = [];
      const add = (s) => {
        const v = String(s || '').trim();
        if (v && !out.includes(v)) out.push(v);
      };
      if (Array.isArray(emp?.site_names)) emp.site_names.forEach(add);
      else if (typeof emp?.site_names === 'string' && emp.site_names.trim()) {
        try {
          const parsed = JSON.parse(emp.site_names);
          if (Array.isArray(parsed)) parsed.forEach(add);
          else add(emp.site_names);
        } catch { add(emp.site_names); }
      }
      add(emp?.site_name);
      return out;
    }

    function getSelectedSites(root) {
      if (!root) return [];
      if (root._selectedSites instanceof Set) return [...root._selectedSites];
      return [...root.querySelectorAll('.ms-list input[type="checkbox"]:checked')]
        .map((cb) => cb.value)
        .filter(Boolean);
    }

    function closeSiteMultiSelects(except) {
      document.querySelectorAll('.multi-select.open').forEach((el) => {
        if (except && el === except) return;
        el.classList.remove('open');
        const p = el.querySelector('.ms-panel');
        if (p) p.hidden = true;
        el.querySelector('.ms-toggle')?.setAttribute('aria-expanded', 'false');
      });
    }

    function fillSiteMultiSelect(root, projects, selected = []) {
      if (!root) return;
      const placeholder = root.dataset.placeholder || 'Select one or more sites';
      const selectedSet = new Set((selected || []).map((s) => String(s).trim()).filter(Boolean));
      root._selectedSites = selectedSet;
      const names = [];
      (projects || []).forEach((p) => {
        const n = String(p?.name || '').trim();
        if (n && !names.includes(n)) names.push(n);
      });
      selectedSet.forEach((s) => { if (!names.includes(s)) names.push(s); });
      names.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));

      root.innerHTML = `
        <button type="button" class="ms-toggle" id="${root.id}-toggle" aria-expanded="false" aria-haspopup="listbox">
          <span class="ms-toggle-label is-placeholder"></span>
          <span class="ms-caret">▾</span>
        </button>
        <div class="ms-panel" hidden>
          <input type="search" class="ms-search" placeholder="Search sites…" autocomplete="off" />
          <div class="ms-list" role="listbox"></div>
        </div>
        <div class="ms-chips"></div>
      `;
      const toggle = root.querySelector('.ms-toggle');
      const label = root.querySelector('.ms-toggle-label');
      const panel = root.querySelector('.ms-panel');
      const search = root.querySelector('.ms-search');
      const list = root.querySelector('.ms-list');
      const chips = root.querySelector('.ms-chips');

      function syncUi() {
        const picked = names.filter((n) => selectedSet.has(n));
        if (!picked.length) {
          label.textContent = placeholder;
          label.classList.add('is-placeholder');
        } else if (picked.length === 1) {
          label.textContent = picked[0];
          label.classList.remove('is-placeholder');
        } else {
          label.textContent = `${picked.length} sites selected`;
          label.classList.remove('is-placeholder');
        }
        chips.innerHTML = picked.map((n) =>
          `<span class="ms-chip"><span title="${escapeHtml(n)}">${escapeHtml(n)}</span><button type="button" data-remove="${escapeHtml(n)}" aria-label="Remove">×</button></span>`
        ).join('');
        chips.querySelectorAll('button[data-remove]').forEach((btn) => {
          btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            selectedSet.delete(btn.dataset.remove);
            list.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
              if (cb.value === btn.dataset.remove) cb.checked = false;
            });
            syncUi();
          });
        });
      }

      function renderList(filter = '') {
        const q = filter.trim().toLowerCase();
        const shown = names.filter((n) => !q || n.toLowerCase().includes(q));
        if (!shown.length) {
          list.innerHTML = `<div class="ms-empty">${names.length ? 'No matching sites' : 'No projects yet'}</div>`;
          return;
        }
        list.innerHTML = shown.map((n) => `
          <label class="ms-option">
            <input type="checkbox" value="${escapeHtml(n)}" ${selectedSet.has(n) ? 'checked' : ''}>
            <span>${escapeHtml(n)}</span>
          </label>
        `).join('');
        list.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
          cb.addEventListener('change', () => {
            if (cb.checked) selectedSet.add(cb.value);
            else selectedSet.delete(cb.value);
            syncUi();
          });
        });
      }

      function setOpen(open) {
        if (open) closeSiteMultiSelects(root);
        root.classList.toggle('open', open);
        panel.hidden = !open;
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open) {
          search.value = '';
          renderList('');
          setTimeout(() => search.focus(), 0);
        }
      }

      toggle.addEventListener('click', (e) => {
        e.preventDefault();
        setOpen(panel.hidden);
      });
      search.addEventListener('input', () => renderList(search.value));
      search.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
      });

      renderList('');
      syncUi();
    }

    document.addEventListener('mousedown', (e) => {
      if (e.target.closest('.multi-select')) return;
      closeSiteMultiSelects();
    });

    // TaskFlow deadlines use IST even when the browser runs in another timezone.
    function parseLocalDate(iso) {
      if (!iso) return null;
      if (typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso)) {
        return new Date(`${iso}T00:00:00+05:30`);
      }
      return new Date(iso);
    }

    function parsePlanDate(iso) {
      if (!iso) return null;
      const raw = String(iso).trim();
      const midnight = /^(\d{4}-\d{2}-\d{2})T00:00(?::00(?:\.0+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/i.exec(raw);
      const day = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : midnight?.[1];
      return day ? new Date(`${day}T18:30:00+05:30`) : parseLocalDate(iso);
    }

    function isRejectedTask(t) {
      return String(t?.status || '').trim().toLowerCase() === 'rejected';
    }

    function isClosedOrRejectedTask(t) {
      const st = String(t?.status || '').trim().toLowerCase();
      const vs = String(t?.verification_status || '').trim().toLowerCase();
      if (st === 'completed' || st === 'rejected') return true;
      if (vs === 'verified') return true;
      return false;
    }

    function hasPendingUpdation(task) {
      return task?.verification_status === 'Updation Required' && !isClosedOrRejectedTask(task);
    }

    function verificationAllowedHoursOf(task) {
      const allowed = Number(task?.verification_allowed_hours);
      return Number.isFinite(allowed) && allowed > 0 ? allowed : null;
    }

    function verificationLeaveIntervals(task, startedAt) {
      const start = parseLocalDate(startedAt);
      if (!start || Number.isNaN(start.getTime())) return [];
      const events = taskEventsOf(task);
      const cancellations = events
        .filter((event) => event?.action === 'verification_leave_cancelled' && event.leave_id && event.at)
        .sort((a, b) => new Date(a.at) - new Date(b.at));
      const verificationEnds = events
        .filter((event) => (
          ['verified', 'verification_rejected'].includes(event?.action)
          && event.at
          && new Date(event.at) >= start
        ))
        .sort((a, b) => new Date(a.at) - new Date(b.at));
      const raw = events
        .filter((event) => event?.action === 'verification_leave_hold' && event.at && event.resume_at)
        .map((event) => {
          const heldAt = parseLocalDate(event.at);
          let resumeAt = parseLocalDate(event.resume_at);
          if (
            !heldAt
            || !resumeAt
            || heldAt < start
            || resumeAt <= heldAt
          ) return null;

          const cancellation = cancellations.find((item) =>
            String(item.leave_id) === String(event.leave_id)
          );
          if (cancellation) {
            const cancelledAt = parseLocalDate(cancellation.at);
            if (!cancelledAt || cancelledAt <= heldAt) return null;
            if (cancelledAt < resumeAt) resumeAt = cancelledAt;
          }
          const verificationEnd = verificationEnds.find((item) => new Date(item.at) > start);
          if (verificationEnd) {
            const endedAt = parseLocalDate(verificationEnd.at);
            if (!endedAt || endedAt <= heldAt) return null;
            if (endedAt < resumeAt) resumeAt = endedAt;
          }
          return resumeAt > heldAt ? { heldAt, resumeAt, event } : null;
        })
        .filter(Boolean)
        .sort((a, b) => a.heldAt - b.heldAt);
      const merged = [];
      raw.forEach((interval) => {
        const previous = merged[merged.length - 1];
        if (previous && interval.heldAt <= previous.resumeAt) {
          if (interval.resumeAt > previous.resumeAt) previous.resumeAt = interval.resumeAt;
          previous.events.push(interval.event);
        } else {
          merged.push({ ...interval, events: [interval.event] });
        }
      });
      return merged;
    }

    function isVerificationOnLeave(task, now = new Date()) {
      if (task?.verification_status !== 'Pending Verification' || !task?.verification_started_at) return false;
      return verificationLeaveIntervals(task, task.verification_started_at)
        .some((interval) => interval.heldAt <= now && now < interval.resumeAt);
    }

    function verificationWorkDueDate(task, now = new Date()) {
      const events = taskEventsOf(task)
        .filter((event) => (
          ['send_for_verification', 'start_verification', 'forward_verification'].includes(event?.action)
          && event.at
        ))
        .sort((a, b) => new Date(a.at) - new Date(b.at));
      const latestHandoff = events
        .filter((event) => ['send_for_verification', 'forward_verification'].includes(event.action))
        .slice(-1)[0];
      const latestStart = events
        .filter((event) => (
          event.action === 'start_verification'
          && (!latestHandoff || new Date(event.at) >= new Date(latestHandoff.at))
        ))
        .slice(-1)[0];
      const fieldStartedAt = parseLocalDate(task?.verification_started_at);
      const handoffAt = latestHandoff?.at || task?.sent_for_verification_at;
      const fieldStartIsCurrent = fieldStartedAt
        && (!handoffAt || fieldStartedAt >= parseLocalDate(handoffAt));
      const startedAt = fieldStartIsCurrent
        ? task.verification_started_at
        : latestStart?.at;
      if (!startedAt) return null;
      const started = parseLocalDate(startedAt);
      if (!started || Number.isNaN(started.getTime())) return null;
      const allowedHours = fieldStartIsCurrent
        ? Number(task?.verification_allowed_hours)
        : Number(latestStart?.allowed_hours);
      if (!Number.isFinite(allowedHours) || allowedHours <= 0) return null;
      const baseDue = addWorkingHours(started, allowedHours, { fromNowIfToday: false });
      const intervals = verificationLeaveIntervals(task, startedAt)
        .filter((interval) => interval.heldAt <= now);
      const heldHours = intervals.reduce((total, interval) => (
        total + elapsedWorkingHoursBetween(interval.heldAt, interval.resumeAt)
      ), 0);
      if (heldHours <= 0) return baseDue;
      const shiftedDue = addWorkingHours(baseDue, heldHours, { fromNowIfToday: false });
      const lastResume = intervals[intervals.length - 1]?.resumeAt;
      return lastResume && shiftedDue < lastResume ? lastResume : shiftedDue;
    }

    function verificationOverdueWorkingHours(task, now = new Date()) {
      const due = verificationWorkDueDate(task, now);
      const started = parseLocalDate(task?.verification_started_at);
      const baseDue = started
        ? addWorkingHours(started, verificationAllowedHoursOf(task), { fromNowIfToday: false })
        : null;
      if (baseDue) {
        const intervals = verificationLeaveIntervals(task, task.verification_started_at);
        const active = intervals.find((interval) => interval.heldAt <= now && now < interval.resumeAt);
        if (active) {
          const snapshot = Number(active.events[0]?.overdue_hours_at_hold);
          if (Number.isFinite(snapshot) && snapshot >= 0) return snapshot;
          const earlier = intervals.filter((interval) => interval.resumeAt <= active.heldAt);
          const previousHoldHours = earlier.reduce((total, interval) => (
            total + elapsedWorkingHoursBetween(interval.heldAt, interval.resumeAt)
          ), 0);
          const dueBeforeHold = previousHoldHours > 0
            ? addWorkingHours(baseDue, previousHoldHours, { fromNowIfToday: false })
            : baseDue;
          return Math.max(0, elapsedWorkingHoursBetween(dueBeforeHold, active.heldAt));
        }
        const latestResumed = intervals.filter((interval) => interval.resumeAt <= now).slice(-1)[0];
        if (latestResumed) {
          const snapshot = Number(latestResumed.events[0]?.overdue_hours_at_hold);
          if (Number.isFinite(snapshot) && snapshot > 0) {
            return snapshot + elapsedWorkingHoursBetween(latestResumed.resumeAt, now);
          }
        }
      }
      if (!due || now <= due) return 0;
      return Math.max(0, elapsedWorkingHoursBetween(due, now));
    }

    function isVerificationOverdueTask(t, now = new Date()) {
      if (t?.verification_status !== 'Pending Verification') return false;
      return verificationOverdueWorkingHours(t, now) > 0;
    }

    const RESCHEDULE_ACTIONS = ['reschedule_approved', 'rescheduled_by_admin'];
    const ACCEPT_ACTIONS = ['start_task', 'reaccept_task'];

    function taskEventsOf(task) {
      if (Array.isArray(task?.task_events)) return task.task_events;
      if (typeof task?.task_events === 'string') {
        try {
          const parsed = JSON.parse(task.task_events);
          return Array.isArray(parsed) ? parsed : [];
        } catch {
          return [];
        }
      }
      return [];
    }

    function leaveTaskHoldEvents(task) {
      return taskEventsOf(task)
        .filter((event) => (
          event?.action === 'leave_task_hold'
          && event.held_at
          && event.resume_at
          && new Date(event.resume_at) > new Date(event.held_at)
        ))
        .sort((a, b) => new Date(a.held_at) - new Date(b.held_at));
    }

    function activeLeaveTaskHold(task, now = new Date()) {
      return leaveTaskHoldEvents(task).find((event) => (
        new Date(event.held_at) <= now && now < new Date(event.resume_at)
      )) || null;
    }

    function scheduleLeaveHoldTransitionRefresh(tasks) {
      if (_leaveHoldTransitionTimer) {
        clearTimeout(_leaveHoldTransitionTimer);
        _leaveHoldTransitionTimer = null;
      }

      const now = Date.now();
      const nextTransition = (tasks || [])
        .flatMap((task) => leaveTaskHoldEvents(task).flatMap((event) => [
          new Date(event.held_at).getTime(),
          new Date(event.resume_at).getTime(),
        ]))
        .filter((timestamp) => Number.isFinite(timestamp) && timestamp > now)
        .sort((a, b) => a - b)[0];
      if (!nextTransition) return;

      const delay = Math.min(nextTransition - now + 100, 2147483647);
      _leaveHoldTransitionTimer = setTimeout(() => {
        _leaveHoldTransitionTimer = null;
        reloadCurrentTaskView();
      }, Math.max(0, delay));
    }

    function isTaskOnHold(task, now = new Date()) {
      return !!task?.is_on_hold || !!activeLeaveTaskHold(task, now);
    }

    function extendDueForLeaveTaskHolds(task, dueValue, anchorValue) {
      let due = dueValue ? new Date(dueValue) : null;
      const anchor = anchorValue ? new Date(anchorValue) : null;
      const now = new Date();
      if (!due || Number.isNaN(due.getTime()) || !anchor || Number.isNaN(anchor.getTime()) || task?.is_on_hold) {
        return due;
      }

      const intervals = [];
      leaveTaskHoldEvents(task).forEach((event) => {
        const start = new Date(event.held_at);
        const end = new Date(event.resume_at);
        const previous = intervals[intervals.length - 1];
        if (previous && start <= previous.end) {
          if (end > previous.end) previous.end = end;
        } else {
          intervals.push({ start, end });
        }
      });

      intervals.forEach((interval) => {
        if (interval.start > now || due <= interval.start || anchor >= interval.end) return;
        const overlapStart = anchor > interval.start ? anchor : interval.start;
        if (interval.end <= overlapStart) return;
        const pausedHours = elapsedWorkingHoursBetween(overlapStart, interval.end);
        if (pausedHours > 0) {
          due = addWorkingHours(due, pausedHours, { fromNowIfToday: false });
        }
      });
      return due;
    }

    function lastEventAt(task, actions) {
      let at = null;
      taskEventsOf(task).forEach((e) => {
        if (e && actions.includes(e.action) && e.at) {
          if (!at || new Date(e.at) > new Date(at)) at = e.at;
        }
      });
      return at;
    }

    /**
     * An approved reschedule stops the timer until the employee accepts again.
     * Falls back to the event log where the reaccept_required column is missing.
     */
    function needsReaccept(task) {
      if (isClosedOrRejectedTask(task)) return false;
      if (task?.reaccept_required !== undefined && task?.reaccept_required !== null) {
        return !!task.reaccept_required;
      }
      if (task?.accepted_at) return false;
      const movedAt = lastEventAt(task, RESCHEDULE_ACTIONS);
      if (!movedAt) return false;
      const acceptedAt = lastEventAt(task, ACCEPT_ACTIONS);
      return !acceptedAt || new Date(acceptedAt) < new Date(movedAt);
    }

    /** The first plan date the admin set — kept even after a reschedule. */
    function originalPlanDate(task) {
      if (task?.original_target_date) return task.original_target_date;
      const firstMove = taskEventsOf(task)
        .filter((e) => e && RESCHEDULE_ACTIONS.includes(e.action) && e.from_target_date)
        .sort((a, b) => new Date(a.at) - new Date(b.at))[0];
      return firstMove?.from_target_date || task?.target_date || null;
    }

    /** The plan date in force now (after any approved reschedule). */
    function activePlanDate(task) {
      return task?.reschedule_approved_target_date || task?.target_date || task?.original_target_date || null;
    }

    /** True when an approved reschedule moved this task off its original plan. */
    function wasRescheduledTask(task) {
      if (task?.reschedule_approved_target_date) return true;
      if (String(task?.reschedule_status || '') === 'Approved') return true;
      return !!lastEventAt(task, RESCHEDULE_ACTIONS);
    }

    /** A plan date with no time means "by close of business" that day. */
    function endOfPlanDay(planDateIso) {
      if (!planDateIso) return null;
      const d = parsePlanDate(planDateIso);
      if (!d || Number.isNaN(d.getTime())) return null;
      const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
      const midnightish = ist.getUTCHours() === 0
        && ist.getUTCMinutes() === 0
        && ist.getUTCSeconds() === 0;
      if (!midnightish) return d;
      ist.setUTCHours(18, 30, 0, 0);
      return new Date(ist.getTime() - 5.5 * 60 * 60 * 1000);
    }

    function workTimerAnchor(task) {
      const leaveHold = activeLeaveTaskHold(task);
      if (leaveHold) return leaveHold.held_at;
      if (task?.is_on_hold) return task.resumed_at || task.accepted_at || null;
      if (task?.resumed_at) return task.resumed_at;
      return task?.accepted_at || null;
    }

    function workTimerBudgetHours(task) {
      const leaveHold = activeLeaveTaskHold(task);
      if (leaveHold && leaveHold.remaining_hours != null) {
        return Number(leaveHold.remaining_hours) || 0;
      }
      if (task?.is_on_hold) {
        const rem = Number(task.hold_remaining_hours);
        if (Number.isFinite(rem) && task.hold_remaining_hours != null) return Math.max(0, rem);
        return Number(task.hours_to_complete) || 0;
      }
      if (task?.resumed_at && task.hold_remaining_hours != null) {
        return Number(task.hold_remaining_hours) || 0;
      }
      return Number(task.hours_to_complete) || 0;
    }

    function deadlineFromTaskHistory(task, beforeAt, depth = 0) {
      if (depth > 8) return null;
      const cutoff = new Date(beforeAt).getTime();
      if (!Number.isFinite(cutoff)) return null;
      const timerActions = [
        'start_task', 'reaccept_task', 'resume',
        'reschedule_approved', 'updation', 'correction', 'overdue_extend',
      ];
      const events = taskEventsOf(task)
        .filter((event) => (
          event?.at
          && new Date(event.at).getTime() <= cutoff
        ))
        .sort((a, b) => new Date(b.at) - new Date(a.at));
      const timerEvent = events.find((event) => timerActions.includes(event.action));
      if (!timerEvent) return null;

      const recordedDue = ['start_task', 'reaccept_task', 'resume'].includes(timerEvent.action)
        ? timerEvent.work_due_at
        : timerEvent.action === 'overdue_extend'
          ? timerEvent.extended_until
          : timerEvent.planned_work_due_at;
      const parsedDue = recordedDue ? parseLocalDate(recordedDue) : null;
      if (parsedDue && !Number.isNaN(parsedDue.getTime())) return parsedDue;

      if (timerEvent.action === 'updation') {
        const timerHours = Number(timerEvent.timer_hours_after_updation);
        if (Number.isFinite(timerHours) && timerHours >= 0) {
          return addWorkingHours(timerEvent.at, timerHours, { fromNowIfToday: false });
        }
        const priorSubmission = events.find((event) =>
          event.action === 'send_for_verification'
        );
        if (!priorSubmission) return null;
        const priorDue = deadlineFromTaskHistory(task, priorSubmission.at, depth + 1);
        const remaining = priorDue && priorDue > parseLocalDate(priorSubmission.at)
          ? elapsedWorkingHoursBetween(priorSubmission.at, priorDue)
          : 0;
        const extraHours = Math.max(0, Number(timerEvent.extra_work_hours) || 0);
        return addWorkingHours(
          timerEvent.at,
          remaining + extraHours,
          { fromNowIfToday: false },
        );
      }

      const anchor = ['start_task', 'reaccept_task', 'resume'].includes(timerEvent.action)
        ? timerEvent.at
        : timerEvent.at || task.accepted_at || task.assigned_at;
      const budget = Number(
        timerEvent.action === 'resume'
          ? timerEvent.remaining_hours
          : timerEvent.action === 'reschedule_approved'
            ? timerEvent.assigned_hours ?? task.original_hours_to_complete ?? task.hours_to_complete
            : timerEvent.hours ?? task.original_hours_to_complete ?? task.hours_to_complete
      );
      if (!anchor || !Number.isFinite(budget) || budget < 0) return null;
      return addWorkingHours(anchor, budget, { fromNowIfToday: false });
    }

    function legacyUpdationWorkDueDate(task) {
      const timerActions = [
        'start_task', 'reaccept_task', 'resume',
        'reschedule_approved', 'updation', 'correction',
      ];
      const latestTimerEvent = taskEventsOf(task)
        .filter((event) => event?.at && timerActions.includes(event.action))
        .sort((a, b) => new Date(b.at) - new Date(a.at))[0];
      if (
        latestTimerEvent?.action !== 'updation'
        || latestTimerEvent.planned_work_due_at
      ) return null;

      const updateAt = parseLocalDate(latestTimerEvent.at);
      if (!updateAt || Number.isNaN(updateAt.getTime())) return null;
      const submission = taskEventsOf(task)
        .filter((event) => (
          event?.action === 'send_for_verification'
          && event.at
          && new Date(event.at) <= updateAt
        ))
        .sort((a, b) => new Date(b.at) - new Date(a.at))[0];
      if (!submission) return null;

      const submittedAt = parseLocalDate(submission.at);
      const priorDue = deadlineFromTaskHistory(task, submission.at);
      if (!submittedAt || !priorDue) return null;
      const remaining = priorDue > submittedAt
        ? elapsedWorkingHoursBetween(submittedAt, priorDue)
        : 0;
      const extraHours = Math.max(0, Number(latestTimerEvent.extra_work_hours) || 0);
      return addWorkingHours(
        updateAt,
        remaining + extraHours,
        { fromNowIfToday: false },
      );
    }

    function legacyCorrectionWorkDueDate(task) {
      const timerActions = [
        'start_task', 'reaccept_task', 'resume',
        'reschedule_approved', 'updation', 'correction', 'overdue_extend',
      ];
      const latestTimerEvent = taskEventsOf(task)
        .filter((event) => event?.at && timerActions.includes(event.action))
        .sort((a, b) => new Date(b.at) - new Date(a.at))[0];
      if (
        latestTimerEvent?.action !== 'correction'
        || latestTimerEvent.timer_hours_after_correction != null
      ) return null;

      const correctionAt = parseLocalDate(latestTimerEvent.at);
      if (!correctionAt) return null;
      const submission = taskEventsOf(task)
        .filter((event) => (
          event?.action === 'send_for_verification'
          && event.at
          && new Date(event.at) <= correctionAt
        ))
        .sort((a, b) => new Date(b.at) - new Date(a.at))[0];
      if (!submission) return null;

      const submittedAt = parseLocalDate(submission.at);
      const priorDue = deadlineFromTaskHistory(task, submission.at);
      if (!submittedAt || !priorDue) return null;
      const remaining = priorDue > submittedAt
        ? elapsedWorkingHoursBetween(submittedAt, priorDue)
        : 0;
      const extraHours = Math.max(
        0,
        Number(latestTimerEvent.extra_work_hours ?? latestTimerEvent.extra_hours) || 0,
      );
      const timerHours = remaining + extraHours;
      return timerHours > 0
        ? addWorkingHours(correctionAt, timerHours, { fromNowIfToday: false })
        : correctionAt;
    }

    /** Hours the task was assigned with, before any hold trimmed the live budget. */
    function assignedHoursOf(task) {
      const orig = Number(task?.original_hours_to_complete);
      if (task?.original_hours_to_complete != null && !Number.isNaN(orig)) return orig;
      const cur = Number(task?.hours_to_complete);
      return Number.isNaN(cur) ? null : cur;
    }

    /**
     * Pre-accept deadline: assigned_at + assigned hours, in office time.
     * This is what the Due column shows before Accept — never a plan date.
     */
    function employeeAssignedDeadline(task) {
      const start = task?.assigned_at || task?.created_at;
      const hours = assignedHoursOf(task);
      if (!start || hours == null || hours <= 0) return null;
      try {
        const due = addWorkingHours(start, hours, { fromNowIfToday: false });
        return extendDueForLeaveTaskHolds(task, due, start);
      } catch (_) {
        return null;
      }
    }

    /**
     * Work overdue. Two ways in:
     *   1. Timer running and the work deadline passed.
     *   2. A rescheduled task whose new plan date passed without a fresh Accept.
     */
    function isAssignmentOverdueTask(t, now = new Date()) {
      if (isClosedOrRejectedTask(t)) return false;
      if (isTaskOnHold(t, now)) return false;
      if (t?.verification_status === 'Pending Verification') return false;

      if (needsReaccept(t)) {
        const planEnd = endOfPlanDay(activePlanDate(t));
        return !!planEnd && now > planEnd;
      }

      if (!t?.accepted_at) return false;
      const due = employeeWorkDueDate(t);
      if (!due) return false;
      return now > due;
    }

    function isDelegatedOverdueTask(t, now = new Date()) {
      if (isClosedOrRejectedTask(t)) return false;
      return isVerificationOverdueTask(t, now) || isAssignmentOverdueTask(t, now);
    }

    /** Live work deadline once accepted (and not waiting on a fresh Accept). */
    function baseEmployeeWorkDueDate(task) {
      if (needsReaccept(task)) return null;
      if (!task?.accepted_at) return null;
      const events = taskEventsOf(task).filter((event) => event?.at);
      const latestGrant = events
        .filter((event) => ['reschedule_approved', 'updation', 'correction', 'verification_rejected'].includes(event.action))
        .sort((a, b) => new Date(b.at) - new Date(a.at))[0];
      const latestExtension = events
        .filter((event) => event.action === 'overdue_extend' && event.extended_until)
        .sort((a, b) => new Date(b.at) - new Date(a.at))[0];
      const latestResume = events
        .filter((event) => event.action === 'resume' && event.work_due_at)
        .sort((a, b) => new Date(b.at) - new Date(a.at))[0];
      const latestAcceptance = events
        .filter((event) => ['start_task', 'reaccept_task'].includes(event.action) && event.work_due_at)
        .sort((a, b) => new Date(b.at) - new Date(a.at))[0];
      const latestDeadlineEvent = [latestGrant, latestExtension, latestResume, latestAcceptance]
        .filter(Boolean)
        .sort((a, b) => new Date(b.at) - new Date(a.at))[0];
      if (latestDeadlineEvent) {
        return parseLocalDate(
          latestDeadlineEvent.action === 'overdue_extend'
            ? latestDeadlineEvent.extended_until
            : latestDeadlineEvent.planned_work_due_at || latestDeadlineEvent.work_due_at
        );
      }
      if (latestDeadlineEvent?.action === 'reschedule_approved') return null;
      const verifierGrantDue = verifierGrantWorkDueDate(task);
      if (verifierGrantDue) return verifierGrantDue;
      if (['Updation Required', 'Verification Rejected'].includes(task.verification_status)) {
        const grantStart = parseLocalDate(task.resumed_at);
        const grantHours = Number(task.hold_remaining_hours);
        if (grantStart && Number.isFinite(grantHours) && grantHours >= 0) {
          return grantHours > 0
            ? addWorkingHours(grantStart, grantHours, { fromNowIfToday: false })
            : grantStart;
        }
      }
      const legacyCorrectionDue = legacyCorrectionWorkDueDate(task);
      if (legacyCorrectionDue) return legacyCorrectionDue;
      if (task.work_due_at) {
        const stored = parseLocalDate(task.work_due_at);
        if (stored && !Number.isNaN(stored.getTime())) return stored;
      }
      const legacyUpdationDue = legacyUpdationWorkDueDate(task);
      if (legacyUpdationDue) return legacyUpdationDue;
      const anchor = workTimerAnchor(task);
      if (!isTaskOnHold(task)) {
        const anchorDate = anchor ? parseLocalDate(anchor) : null;
        const timerEvent = taskEventsOf(task)
          .map((event) => {
            if (!event?.at) return null;
            const eventAt = parseLocalDate(event.at);
            let dueAt = null;
            if (['start_task', 'reaccept_task', 'resume'].includes(event.action)) {
              dueAt = parseLocalDate(event.work_due_at);
            } else if (event.action === 'overdue_extend') {
              dueAt = parseLocalDate(event.extended_until);
            } else if (['reschedule_approved', 'updation', 'correction'].includes(event.action)) {
              dueAt = parseLocalDate(event.planned_work_due_at);
            }
            return eventAt && dueAt ? { eventAt, dueAt } : null;
          })
          .filter((event) => event && (!anchorDate || event.eventAt >= anchorDate))
          .sort((a, b) => b.eventAt - a.eventAt)[0];
        if (timerEvent) return timerEvent.dueAt;
      }
      const hours = workTimerBudgetHours(task);
      if (!anchor || Number.isNaN(hours) || hours < 0) return null;
      if (hours === 0) {
        // A resumed task with no saved time is due when it was resumed.
        return task?.resumed_at ? parseLocalDate(task.resumed_at) : null;
      }
      return addWorkingHours(anchor, hours, { fromNowIfToday: false });
    }

    function employeeWorkDueDate(task) {
      const due = baseEmployeeWorkDueDate(task);
      return extendDueForLeaveTaskHolds(task, due, workTimerAnchor(task));
    }

    /**
     * The one date the employee sees in Due: a real work deadline, never the
     * admin's plan/target date. Accept moves it from assign-based to accept-based.
     */
    function employeeDueDate(task) {
      return employeeWorkDueDate(task) || employeeAssignedDeadline(task);
    }

    /** Whole calendar days a task has been overdue (0 = went overdue today). */
    function overdueCalendarDays(task, now = new Date()) {
      const since = task?.overdue_since_at
        ? parseLocalDate(task.overdue_since_at)
        : (needsReaccept(task) ? endOfPlanDay(activePlanDate(task)) : employeeWorkDueDate(task));
      if (!since || Number.isNaN(since.getTime()) || now <= since) return 0;
      const a = new Date(since.getFullYear(), since.getMonth(), since.getDate());
      const b = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      return Math.max(0, Math.round((b - a) / 86400000));
    }

    function fmtOverdueDateCell(task, now = new Date()) {
      const delays = taskOverdueDurations(task, now);
      const details = [];
      const workDue = employeeWorkDueDate(task);
      if (workDue && (delays.employeeHours > 0 || isAssignmentOverdueTask(task, now))) {
        details.push(`<div>Work due: ${escapeHtml(fmtDate(workDue.toISOString()))}</div>`);
      }
      if (delays.employeeHours > 0) {
        details.push(`<div style="color:#d33;font-size:0.8rem;font-weight:600">Employee overdue by: <span data-overdue-timer-id="${escapeHtml(String(task.id))}" data-overdue-timer-kind="employee">${escapeHtml(formatOverdueDuration(delays.employeeHours))}</span> ${tfIcon('dot')}</div>`);
      }
      if (task.verification_status === 'Pending Verification') {
        const verificationDue = verificationWorkDueDate(task);
        if (isVerificationOnLeave(task, now)) {
          const resumeAt = verificationLeaveIntervals(task, task.verification_started_at)
            .find((interval) => interval.heldAt <= now && now < interval.resumeAt)?.resumeAt;
          details.push(`<div>Verification timer <span data-overdue-timer-id="${escapeHtml(String(task.id))}" data-overdue-timer-kind="verification-pause">Paused for approved leave${resumeAt ? ` until ${escapeHtml(fmtDate(resumeAt.toISOString()))}` : ''}</span>.</div>`);
          if (verificationDue) {
            details.push(`<div>Verify due after leave: ${escapeHtml(fmtDate(verificationDue.toISOString()))}</div>`);
          }
        } else if (verificationDue) {
          const timerAttrs = `data-overdue-timer-id="${escapeHtml(String(task.id))}"`;
          if (now > verificationDue) {
            details.push(`<div style="color:#d33;font-size:0.8rem;font-weight:600">Verify overdue by: <span ${timerAttrs} data-overdue-timer-kind="verifier">${escapeHtml(formatOverdueDuration(delays.verifierHours))}</span> ${tfIcon('dot')}</div>`);
          } else {
            const remainingHours = Math.max(0, elapsedWorkingHoursBetween(now, verificationDue));
            details.push(`<div>Verify due in: <span ${timerAttrs} data-overdue-timer-kind="verify-countdown">${escapeHtml(formatOverdueDuration(remainingHours))}</span></div>`);
          }
        }
      }
      if (details.length) return details.join('');

      // Rescheduled but never accepted again — the plan date is the miss here.
      if (needsReaccept(task) && isAssignmentOverdueTask(task, now)) {
        const planEnd = endOfPlanDay(activePlanDate(task));
        const days = overdueCalendarDays(task, now);
        return `
          <div>Rescheduled to: ${planEnd ? fmtDate(planEnd.toISOString()) : '—'}</div>
          <div style="color:#d33;font-size:0.8rem;font-weight:600">Not accepted again${days > 0 ? ` · ${days} day${days !== 1 ? 's' : ''} overdue` : ''} ${tfIcon('dot')}</div>
        `;
      }
      const plan = activePlanDate(task);
      const daysOverdue = plan ? Math.floor((now - parseLocalDate(plan)) / 86400000) : 0;
      return `
        <div>${plan ? fmtDateOnly(plan) : '—'}</div>
        <div style="color:#d33;font-size:0.8rem;font-weight:600">${daysOverdue <= 0 ? 'Overdue today' : `${daysOverdue} day${daysOverdue !== 1 ? 's' : ''} overdue ${tfIcon('dot')}`}</div>
      `;
    }
    
    function fmtDate(iso) {
      if (!iso) return '—';
      const d = parsePlanDate(iso);
      if (!d || Number.isNaN(d.getTime())) return '—';
      return d.toLocaleString(undefined, {
        timeZone: 'Asia/Kolkata',
        day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit'
      });
    }
    function fmtDateOnly(iso) {
      if (!iso) return '—';
      const raw = String(iso);
      const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(raw);
      const d = dateOnly ? new Date(`${raw}T00:00:00Z`) : new Date(raw);
      if (!d || Number.isNaN(d.getTime())) return '—';
      return d.toLocaleDateString(undefined, {
        timeZone: dateOnly ? 'UTC' : 'Asia/Kolkata',
        day: '2-digit', month: 'short', year: 'numeric'
      });
    }
    function fmtSheetDateTime(iso) {
      if (!iso) return '—';
      const d = parsePlanDate(iso);
      if (Number.isNaN(d.getTime())) return '—';
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).formatToParts(d);
      const part = (type) => parts.find((item) => item.type === type)?.value || '';
      return `${part('day')}/${part('month')}/${part('year')} ${part('hour')}:${part('minute')}:${part('second')}`;
    }
    
    function fmtDeadlineDateOnlyWithHours(iso, hours) {
      const d = fmtDateOnly(iso);
      return hours != null ? `${d} · ${hours}h` : d;
    }

    const OFFICE_HOURS = {
      startH: 9, startM: 30,
      endH: 18, endM: 30,
      lunchStartH: 13, lunchStartM: 0,
      lunchEndH: 14, lunchEndM: 0
    };

    function atTime(date, h, m) {
      const d = new Date(date);
      d.setHours(h, m, 0, 0);
      return d;
    }

    // Moves a moment forward to the next valid working instant: not on a Sunday,
    // not before opening, not after closing, and not during lunch.
    function snapToWorkingMoment(date) {
      let d = new Date(date);
      for (let guard = 0; guard < 30; guard++) { // guard against any edge-case infinite loop
        if (d.getDay() === 0) { // Sunday — jump to Monday 9:30
          d.setDate(d.getDate() + 1);
          d = atTime(d, OFFICE_HOURS.startH, OFFICE_HOURS.startM);
          continue;
        }
        const dayStart = atTime(d, OFFICE_HOURS.startH, OFFICE_HOURS.startM);
        const dayEnd = atTime(d, OFFICE_HOURS.endH, OFFICE_HOURS.endM);
        const lunchStart = atTime(d, OFFICE_HOURS.lunchStartH, OFFICE_HOURS.lunchStartM);
        const lunchEnd = atTime(d, OFFICE_HOURS.lunchEndH, OFFICE_HOURS.lunchEndM);

        if (d < dayStart) { d = dayStart; continue; }
        if (d >= dayEnd) {
          d.setDate(d.getDate() + 1);
          d = atTime(d, OFFICE_HOURS.startH, OFFICE_HOURS.startM);
          continue;
        }
        if (d >= lunchStart && d < lunchEnd) { d = new Date(lunchEnd); continue; }
        return d; // valid working instant
      }
      return d;
    }
    
    function addWorkingHours(startDate, hours, { fromNowIfToday = true } = {}) {
      let remainingMs = (Number(hours) || 0) * 3600000;
      let current = snapToWorkingMoment(parseLocalDate(startDate));

      // For a target date of today, start from "now" so the preview is not already
      // in the past. Employee due dates pass fromNowIfToday:false so they stay
      // anchored to the real assign/create time.
      if (fromNowIfToday) {
        const now = snapToWorkingMoment(new Date());
        const targetDay = parseLocalDate(startDate);
        const isSameCalendarDay = targetDay.getFullYear() === new Date().getFullYear()
          && targetDay.getMonth() === new Date().getMonth()
          && targetDay.getDate() === new Date().getDate();
        if (isSameCalendarDay && now > current) {
          current = now;
        }
      }

      if (remainingMs <= 0) return current;

      for (let guard = 0; guard < 1000 && remainingMs > 0; guard++) {
        const dayEnd = atTime(current, OFFICE_HOURS.endH, OFFICE_HOURS.endM);
        const lunchStart = atTime(current, OFFICE_HOURS.lunchStartH, OFFICE_HOURS.lunchStartM);
        const segmentEnd = current < lunchStart ? lunchStart : dayEnd;
        const availableMs = segmentEnd - current;

        if (remainingMs <= availableMs) {
          current = new Date(current.getTime() + remainingMs);
          remainingMs = 0;
        } else {
          remainingMs -= availableMs;
          current = snapToWorkingMoment(segmentEnd);
        }
      }
      return current;
    }

    /** Working hours elapsed between two instants (office hours, minus lunch, Sun off). */
    function elapsedWorkingHoursBetween(startDate, endDate) {
      const start = snapToWorkingMoment(parseLocalDate(startDate));
      const end = snapToWorkingMoment(new Date(endDate));
      if (!start || !end || end <= start) return 0;
      let totalMs = 0;
      let current = new Date(start);
      for (let guard = 0; guard < 1000 && current < end; guard++) {
        const dayEnd = atTime(current, OFFICE_HOURS.endH, OFFICE_HOURS.endM);
        const lunchStart = atTime(current, OFFICE_HOURS.lunchStartH, OFFICE_HOURS.lunchStartM);
        const segmentEnd = current < lunchStart ? lunchStart : dayEnd;
        const effectiveEnd = end < segmentEnd ? end : segmentEnd;
        if (effectiveEnd > current) totalMs += effectiveEnd - current;
        if (end <= segmentEnd) break;
        current = snapToWorkingMoment(segmentEnd);
      }
      return totalMs / 3600000;
    }

    function formatDurationShort(ms) {
      const totalSeconds = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
      const seconds = totalSeconds % 60;
      const totalMinutes = Math.floor(totalSeconds / 60);
      const minutes = totalMinutes % 60;
      const hours = Math.floor(totalMinutes / 60);
      const parts = [];
      if (hours) parts.push(`${hours}h`);
      if (minutes || hours) parts.push(`${minutes}m`);
      parts.push(`${seconds}s`);
      return parts.join(' ');
    }

    function formatHoursLabel(h) {
      const n = Number(h);
      if (!n || Number.isNaN(n)) return '—';
      return n % 1 === 0 ? `${n}h` : `${n.toFixed(1)}h`;
    }

    /** Remaining working-time budget until due (excludes nights, lunch, Sunday). */
    function workingTimeLeftMs(from, due) {
      if (!due || !from) return 0;
      const hours = elapsedWorkingHoursBetween(from, due);
      return Math.max(0, hours * 3600000);
    }

    /**
     * Employee My Tasks Due cell: always a work deadline plus live countdown.
     * The admin's plan/target date is never shown here — before Accept it is
     * assign time + hours, after Accept it is accept time + hours.
     */
    function fmtEmployeeTimerHtml(task, now = new Date()) {
      const scheduledLeaveHold = activeLeaveTaskHold(task, now);
      if (task.is_on_hold || scheduledLeaveHold) {
        const resumeText = scheduledLeaveHold
          ? ` until ${new Date(scheduledLeaveHold.resume_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`
          : '';
        const rem = task.hold_remaining_hours ?? task.hours_to_complete;
        return `
          <div class="task-timer-hold">${tfIcon('pause')} Timer paused${resumeText}</div>
          <div class="task-timer-sub">${scheduledLeaveHold ? 'Paused for approved half-day leave' : `${formatHoursLabel(rem)} saved — tap Resume to continue`}</div>
        `;
      }
      // Rescheduled: plan moved, timer reset, waiting for a fresh Accept.
      if (needsReaccept(task)) {
        const planEnd = endOfPlanDay(activePlanDate(task));
        const hrs = formatHoursLabel(assignedHoursOf(task));
        if (isAssignmentOverdueTask(task, now)) {
          const days = overdueCalendarDays(task, now);
          return `
            <div class="task-timer-due">Rescheduled to ${planEnd ? fmtDateOnly(planEnd.toISOString()) : '—'}</div>
            <div class="task-timer-overdue">${tfIcon('dot')} Not accepted${days > 0 ? ` · ${days} day${days !== 1 ? 's' : ''} overdue` : ''}</div>
          `;
        }
        return `
          <div class="task-timer-due">Rescheduled to ${planEnd ? fmtDateOnly(planEnd.toISOString()) : '—'}</div>
          <div class="task-timer-sub">Accept again to start the ${hrs} timer</div>
        `;
      }
      if (!task.accepted_at) {
        const deadline = employeeAssignedDeadline(task);
        const assignedAt = task.assigned_at || task.created_at;
        if (deadline) {
          return `<div class="task-timer-due">Due ${fmtDate(deadline.toISOString())}</div>`;
        }
        if (assignedAt) {
          return `
            <div class="task-timer-due">Assigned ${fmtDate(assignedAt)}</div>
            <div class="task-timer-sub">No hours set · Accept to start after hours are added</div>
          `;
        }
        return `<div class="task-timer-wait">Accept task to start timer</div>`;
      }
      if (task.verification_status === 'Pending Verification') {
        return `
          <div class="task-timer-due">Sent for verification</div>
          <div class="task-timer-sub">Waiting on ${escapeHtml(task.verifier?.full_name ?? 'verifier')}</div>
        `;
      }
      const hours = workTimerBudgetHours(task);
      const workDue = employeeWorkDueDate(task);
      if (!workDue) {
        if (!hours || hours <= 0) {
          return `<div class="task-timer-due">Accepted ${fmtDate(task.accepted_at)}</div>`;
        }
        return `<div class="task-timer-wait">Accept task to start timer</div>`;
      }

      if (isAssignmentOverdueTask(task, now)) {
        const employeeOverdueHours = taskOverdueDurations(task, now).employeeHours;
        const overdueMs = employeeOverdueHours > 0
          ? employeeOverdueHours * 3600000
          : workingTimeLeftMs(workDue, now);
        return `
          <div class="task-timer-due">Due ${fmtDate(workDue.toISOString())}</div>
          <div class="task-timer-overdue">${tfIcon('dot')} Overdue by ${formatDurationShort(overdueMs)}</div>
        `;
      }

      const msLeft = workingTimeLeftMs(now, workDue);
      const urgent = msLeft < 30 * 60 * 1000;
      return `
        <div class="task-timer-due">Due ${fmtDate(workDue.toISOString())}</div>
        <div class="task-timer-left${urgent ? ' task-timer-urgent' : ''}">${tfIcon('clock')} ${formatDurationShort(msLeft)} left</div>
      `;
    }

    // Employee due date plain text (fallback)
    function fmtDueDateFromCreated(task) {
      const scheduledLeaveHold = activeLeaveTaskHold(task);
      if (task.is_on_hold || scheduledLeaveHold) {
        if (scheduledLeaveHold) return `⏸ Leave hold until ${new Date(scheduledLeaveHold.resume_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`;
        return `⏸ On hold · ${formatHoursLabel(task.hold_remaining_hours ?? task.hours_to_complete)} saved`;
      }
      if (needsReaccept(task)) {
        const planEnd = endOfPlanDay(activePlanDate(task));
        return `${planEnd ? fmtDateOnly(planEnd.toISOString()) : '—'} · accept again to start timer`;
      }
      const due = employeeDueDate(task);
      if (!due) return task.accepted_at ? fmtDate(task.accepted_at) : 'Accept task to start timer';
      const hrsLabel = task.accepted_at
        ? formatHoursLabel(workTimerBudgetHours(task))
        : `${formatHoursLabel(assignedHoursOf(task))} deadline`;
      return `${fmtDate(due.toISOString())} · ${hrsLabel}`;
    }

    let myTasksTimerCache = [];
    let myVerificationTimerCache = [];

    /** Accepted / in-progress work that can justify Hold (switching between tasks). */
    function isActiveAcceptedWorkTask(task) {
      if (!task?.accepted_at) return false;
      if (isRejectedTask(task) || task.status === 'Completed') return false;
      if (task.status === 'Pending') return false;
      if (task.verification_status === 'Pending Verification') return false;
      return task.status === 'In Progress' || task.status === 'Ticket Raised' || isTaskOnHold(task);
    }

    function isActiveStartedVerificationTask(task) {
      const uid = String(state.user?.id || '');
      const verifierId = String(task?.verifier?.id || task?.verifier_id || '');
      return Boolean(
        uid
        && (verifierId === uid || String(task?.verification_started_by || '') === uid)
        && task?.verification_status === 'Pending Verification'
        && verificationHasStarted(task)
      );
    }

    function countMyActiveAcceptedTasks(extraTask) {
      const uid = String(state.user?.id || '');
      const byId = new Map();
      (myTasksTimerCache || []).forEach((t) => {
        const assignee = String(t.assigned_to_user?.id || t.assigned_to || '');
        if (uid && assignee && assignee !== uid) return;
        if (isActiveAcceptedWorkTask(t)) byId.set(String(t.id), t);
      });
      if (extraTask && isActiveAcceptedWorkTask(extraTask)) {
        const assignee = String(extraTask.assigned_to_user?.id || extraTask.assigned_to || '');
        if (!uid || !assignee || assignee === uid) byId.set(String(extraTask.id), extraTask);
      }
      (myVerificationTimerCache || []).forEach((t) => {
        if (isActiveStartedVerificationTask(t)) byId.set(String(t.id), t);
      });
      return byId.size;
    }

    function hasOtherOngoingAcceptedTask(task) {
      const uid = String(state.user?.id || '');
      return (myTasksTimerCache || []).some((t) => {
        if (String(t.id) === String(task?.id)) return false;
        const assignee = String(t.assigned_to_user?.id || t.assigned_to || '');
        if (uid && assignee && assignee !== uid) return false;
        return isActiveAcceptedWorkTask(t) && t.status === 'In Progress' && !isTaskOnHold(t);
      });
    }

    /** Keep one accepted task in progress; Resume remains available to avoid stuck holds. */
    function canShowHoldForTask(task) {
      return countMyActiveAcceptedTasks(task) >= 2 && hasOtherOngoingAcceptedTask(task);
    }

    function canShowResumeForTask(task) {
      if (!task?.is_on_hold || activeLeaveTaskHold(task)) return false;
      return true;
    }

    function refreshEmployeeTimerDisplays() {
      const now = new Date();
      document.querySelectorAll('[data-task-timer-id]').forEach((el) => {
        const id = el.dataset.taskTimerId;
        const task = myTasksTimerCache.find((t) => t.id === id);
        if (task) el.innerHTML = fmtEmployeeTimerHtml(task, now);
      });
      document.querySelectorAll('[data-task-timer-card-id]').forEach((el) => {
        const id = el.dataset.taskTimerCardId;
        const task = myTasksTimerCache.find((t) => t.id === id);
        if (task) el.innerHTML = fmtEmployeeTimerHtml(task, now);
      });
    }

    function refreshOverdueTimerDisplays() {
      const now = new Date();
      const timerElements = [...document.querySelectorAll('[data-overdue-timer-id]')];
      const needsNewOverdueLabels = overdueTasksCache.some((task) => {
        const delays = taskOverdueDurations(task, now);
        const taskTimers = timerElements.filter(
          (el) => el.dataset.overdueTimerId === String(task.id),
        );
        const verificationDue = task.verification_status === 'Pending Verification'
          ? verificationWorkDueDate(task)
          : null;
        const verificationPaused = isVerificationOnLeave(task, now);
        const hasPauseLabel = taskTimers.some((el) => el.dataset.overdueTimerKind === 'verification-pause');
        return (
          (delays.employeeHours > 0 && !taskTimers.some((el) => el.dataset.overdueTimerKind === 'employee'))
          || (verificationPaused !== hasPauseLabel)
          || (!verificationPaused && verificationDue && now > verificationDue
            && !taskTimers.some((el) => el.dataset.overdueTimerKind === 'verifier'))
        );
      });
      if (needsNewOverdueLabels) {
        renderOverdueTasksTable(els.overdueTasksList, overdueTasksCache);
        renderTaskList(els.overdueTasksCards, overdueTasksCache, {
          showAssignee: true,
          allowActions: true,
          overdueMode: true,
        });
        return;
      }

      timerElements.forEach((el) => {
        const task = overdueTasksCache.find((item) => String(item.id) === el.dataset.overdueTimerId);
        if (!task) return;
        const delays = taskOverdueDurations(task, now);
        if (el.dataset.overdueTimerKind === 'employee') {
          el.textContent = formatOverdueDuration(delays.employeeHours);
        } else if (el.dataset.overdueTimerKind === 'verifier') {
          el.textContent = formatOverdueDuration(delays.verifierHours);
        } else if (el.dataset.overdueTimerKind === 'verify-countdown') {
          const due = verificationWorkDueDate(task);
          const remainingHours = due && now < due
            ? Math.max(0, elapsedWorkingHoursBetween(now, due))
            : 0;
          el.textContent = formatOverdueDuration(remainingHours);
        } else if (el.dataset.overdueTimerKind === 'verification-pause') {
          const resumeAt = verificationLeaveIntervals(task, task.verification_started_at)
            .find((interval) => interval.heldAt <= now && now < interval.resumeAt)?.resumeAt;
          el.textContent = resumeAt
            ? `Paused for approved leave until ${fmtDate(resumeAt.toISOString())}`
            : 'Verification timer running';
        }
      });
    }

    function fmtCalculatedDeadline(targetDateIso, hours) {
      if (!targetDateIso) return '—';
      const due = addWorkingHours(targetDateIso, hours);
      const d = fmtDate(due.toISOString());
      return hours != null ? `${d} · ${hours}h` : d;
    }

    function toDatetimeLocalValue(iso) {
      if (!iso) return '';
      const d = new Date(iso);
      const pad = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }
    let correctionPreviewSequence = 0;
    async function refreshCorrectionPreview() {
      const task = state.correctionTask;
      if (!task?.id) return;
      const dueLabel = document.getElementById('correctionCurrentDue');
      const timeAtSubmission = document.getElementById('correctionTimeAtSubmission');
      const timerLabel = document.getElementById('correctionTimeAfterExtra');
      const hoursInfo = document.getElementById('correctionHoursInfo');
      const targetStatus = document.getElementById('correctionTargetStatus');
      const finalTarget = document.getElementById('correctionFinalTarget');
      const hours = Math.max(0, Number(document.getElementById('correction-extra-work')?.value) || 0);
      const seq = ++correctionPreviewSequence;
      try {
        const query = new URLSearchParams({ extra_hours: String(hours) });
        const changeTarget = document.getElementById('correction-change-target')?.checked;
        const newTarget = document.getElementById('correction-new-due')?.value || '';
        if (changeTarget && newTarget) query.set('target_date', newTarget);
        const preview = await api(
          `/tasks/${task.id}/updation-preview?${query.toString()}`,
        );
        if (seq !== correctionPreviewSequence) return;
        const due = preview.target_date ? parsePlanDate(preview.target_date) : null;
        if (dueLabel) {
          dueLabel.innerHTML = `Target date: <strong>${due ? escapeHtml(fmtDate(due.toISOString())) : '—'}</strong>`;
        }
        if (timeAtSubmission) {
          timeAtSubmission.textContent = preview.remaining_work_hours_at_submission == null
            ? updationWorkTimeUnavailableReason(preview)
            : formatUpdationWorkTime(preview.remaining_work_hours_at_submission);
        }
        if (timerLabel) {
          timerLabel.textContent = `${formatUpdationWorkTime(preview.total_hours)} from when correction is sent`;
        }
        if (hoursInfo) {
          hoursInfo.textContent = `${hours}h extra work granted = ${preview.total_hours}h timer from correction time`;
        }
        if (finalTarget) {
          finalTarget.textContent = preview.final_target
            ? `Projected employee due: ${fmtDate(preview.final_target)}`
            : '';
        }
        if (targetStatus) {
          targetStatus.textContent = !preview.target_date
            ? 'No original target date to compare.'
            : preview.exceeds
              ? 'Projected employee due exceeds the target date.'
              : 'Projected employee due is within the target date.';
          targetStatus.style.color = !preview.target_date ? '' : preview.exceeds ? '#dc2626' : '#15803d';
        }
      } catch (err) {
        if (seq !== correctionPreviewSequence) return;
        if (dueLabel) dueLabel.textContent = 'Could not load the current target date.';
        if (timeAtSubmission) timeAtSubmission.textContent = 'Unavailable';
        if (timerLabel) timerLabel.textContent = 'Preview unavailable';
        if (hoursInfo) hoursInfo.textContent = err.message || 'Could not preview correction time.';
        if (targetStatus) {
          targetStatus.textContent = 'Could not check the target date impact.';
          targetStatus.style.color = '#dc2626';
        }
        if (finalTarget) finalTarget.textContent = '';
      }
    }
    function escapeHtml(str) {
      const div = document.createElement('div');
      div.textContent = str ?? '';
      return div.innerHTML;
    }
    function escapeHtmlAttribute(value) {
      return escapeHtml(value).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    // Builds the "Project: / Task Type: / Details: [/ Assigned to:]" block used
    // in the Task Details column of both the All Tasks and My Tasks tables.
    function buildTaskDetailsHtml(task, { showAssignee = false } = {}) {
      const desc = task.description ?? '';
      const shortDesc = desc.length > 100 ? desc.slice(0, 100) + '…' : desc;
      let html = `
        <div class="task-detail-line"><span class="task-detail-label">Project:</span> ${escapeHtml(task.project?.name ?? '—')}</div>
        <div class="task-detail-line"><span class="task-detail-label">Task Type:</span> ${escapeHtml(task.task_type?.name ?? '—')}</div>
        <div class="task-detail-line"><span class="task-detail-label">Details:</span> ${escapeHtml(shortDesc)}</div>
      `;
      if (showAssignee) {
        html += `<div class="task-detail-line"><span class="task-detail-label">Assigned to:</span> ${escapeHtml(task.assigned_to_user?.full_name ?? '—')}</div>`;
      }
      return html;
    }

    // ─── auth (login handled by React AuthContext) ────────────────────────────────
    function logout() {
      state.token = null; state.user = null;
      localStorage.removeItem('tf_token'); localStorage.removeItem('tf_user');
      if (window._badgeInterval) clearInterval(window._badgeInterval);
      if (typeof _onLogout === 'function') _onLogout();
    }
    function bindAuthControls() {
      if (els.logoutBtn) els.logoutBtn?.addEventListener('click', logout);
    }
    bindAuthControls();

    // ─── sidebar toggle ─────────────────────────────────────────────────────────
    function isMobileNav() {
      return window.matchMedia('(max-width: 768px)').matches;
    }
    function closeSidebar() {
      els.sidebar?.classList.remove('open');
      if (els.sidebarOverlay) {
        els.sidebarOverlay.hidden = true;
        els.sidebarOverlay.setAttribute('hidden', '');
      }
      document.body.classList.remove('sidebar-open');
    }
    function scrollTaskflowToTop() {
      const scrollContainer = document.getElementById('tf-react-root');
      scrollContainer?.scrollTo({ top: 0, behavior: 'smooth' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    function openSidebar() {
      els.sidebar?.classList.add('open');
      // Overlay is visual-only on mobile; close only via ☰ (menuToggle).
      if (els.sidebarOverlay) {
        if (isMobileNav()) {
          els.sidebarOverlay.hidden = false;
          els.sidebarOverlay.removeAttribute('hidden');
        } else {
          els.sidebarOverlay.hidden = true;
          els.sidebarOverlay.setAttribute('hidden', '');
        }
      }
      document.body.classList.add('sidebar-open');
    }
    // Assign (not addEventListener) so a re-mount replaces the handler instead of
    // stacking a second one — two handlers on ☰ open and close the drawer in the same click.
    if (els.menuToggle) {
      els.menuToggle.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (els.sidebar?.classList.contains('open')) closeSidebar();
        else openSidebar();
      };
    }
    // Do not close on overlay / outside / main clicks — only ☰ toggles.
    if (_sidebarResizeHandler) window.removeEventListener('resize', _sidebarResizeHandler);
    _sidebarResizeHandler = () => {
      if (els.sidebar?.classList.contains('open')) openSidebar();
    };
    window.addEventListener('resize', _sidebarResizeHandler);

    // Close sidebar when the overlay (backdrop) is tapped on mobile.
    if (els.sidebarOverlay) {
      els.sidebarOverlay.onclick = (e) => {
        e.preventDefault();
        if (isMobileNav()) closeSidebar();
      };
    }

    // Close sidebar when clicking anywhere outside the sidebar on mobile.
    if (!window._tfOutsideSidebarBound) {
      window._tfOutsideSidebarBound = true;
      document.addEventListener('click', (e) => {
        if (!isMobileNav()) return;
        if (!els.sidebar?.classList.contains('open')) return;
        // Ignore clicks inside the sidebar itself or on the toggle button.
        if (els.sidebar.contains(e.target)) return;
        if (els.menuToggle?.contains(e.target)) return;
        closeSidebar();
      });
    }

    // ─── app shell ───────────────────────────────────────────────────────────────
    async function enterApp() {
      if (!state.user?.id) {
        console.warn('[enterApp] skipped — user missing');
        return;
      }
      if (els.appScreen) els.appScreen.hidden = false;
      if (els.userName) els.userName.textContent = state.user.full_name || state.user.username || '';
      if (els.userRoleTag) {
        els.userRoleTag.textContent = state.user.is_mis_executive
          ? 'MIS executive'
          : state.user.role || '';
      }
      try {
        const vis = await api('/master/nav-visibility');
        state.navVis = vis.map || {};
        state.navModules = vis.modules || [];
      } catch {
        state.navVis = {};
      }
      buildNav();
      setupTopbarQuick();
      try {
        if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
          Notification.requestPermission().catch(() => { });
        }
      } catch (_) { }
      // Desktop: sidebar open by default; mobile: closed
      if (isMobileNav()) closeSidebar();
      else openSidebar();

      // Refresh permissions from DB (e.g. Add task just enabled by admin)
      try {
        const me = await api('/auth/me');
        if (me && me.id) {
          state.user = { ...state.user, ...me };
          localStorage.setItem('tf_user', JSON.stringify(state.user));
          if (typeof window.dispatchEvent === 'function') {
            window.dispatchEvent(new CustomEvent('tf:user-refreshed', { detail: state.user }));
          }
          buildNav();
          setupTopbarQuick();
        }
      } catch (_) { /* keep cached user */ }

      await loadMasterData().catch(() => { });
      const requestedView = new URLSearchParams(window.location.search).get('view');
      const initialView =
        requestedView === 'buddyrequests' ||
        (requestedView === 'leaveapprovals' && state.user?.role === 'admin')
          ? requestedView
          : state.user?.role === 'admin'
            ? 'dashboard'
            : 'my';
      switchView(initialView);
      // Refresh badge counts now and every 15s
      refreshNavBadges();
      if (window._badgeInterval) clearInterval(window._badgeInterval);
      window._badgeInterval = setInterval(() => {
        refreshNavBadges();
        if (state.activeView === 'verifications') loadVerifications({ quiet: true });
      }, 15000);
      if (window._leaveCancelInterval) clearInterval(window._leaveCancelInterval);
      window._leaveCancelInterval = setInterval(() => {
        if (state.activeView === 'applyleave' && _myLeaveRows.length) {
          renderMyLeavesList(_myLeaveRows);
        }
      }, 30000);
      if (window._timerInterval) clearInterval(window._timerInterval);
      window._timerInterval = setInterval(() => {
        if (state.activeView === 'my') refreshEmployeeTimerDisplays();
        if (state.activeView === 'overdue') refreshOverdueTimerDisplays();
        refreshRecurringTaskTimers();
      }, 1000);
      try {
        if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
          Notification.requestPermission().catch(() => { });
        }
      } catch (_) { }
      // Head/admin: unresolved leave covers (buddy declined) — popup until resolved
      checkLeaveCoverAlerts();
    }

    function viewerNavRole() {
      const u = state.user || {};
      const role = String(u.role || '').toLowerCase().trim();
      const dept = String(u.department || '').toLowerCase().trim();
      const desig = String(u.designation || '').toLowerCase().trim();
      if (role === 'client' || dept === 'client') return 'client';
      if (role === 'admin') return 'admin';
      if (u.is_mis_executive || /\bmis\b/.test(`${u.department || ''} ${u.designation || ''}`)) {
        return 'mis';
      }
      const blob = `${role} ${dept} ${desig}`;
      const head =
        !!u.is_head ||
        role === 'head' ||
        desig === 'head' ||
        /site incharge|project head|site head/.test(blob);
      if (
        dept === 'site engineer' ||
        /site engineer|jr\.?\s*site engineer|site incharge|site coordinator|co-?ordinator/.test(blob)
      ) {
        return head ? 'site_head' : 'site';
      }
      if (head && /incharge|project head|\bhead\b/.test(blob)) return 'site_head';
      return 'employee';
    }

    function visOk(key) {
      const map = state.navVis || {};
      const row = map[key];
      const who = viewerNavRole();
      if (who === 'client') return false;
      // Admin always keeps Add / All / Overdue menus
      if (who === 'admin' && (key === 'add' || key === 'all' || key === 'overdue')) return true;
      // Rating Report: admin always; everyone else only if MIS enabled it in Who sees what
      if (key === 'rating-report') return who === 'admin' || (!!row && row[who] === true);
      // Per-user Add task flag (Permissions) overrides role map for "add"
      if (key === 'add' && (state.user?.role === 'admin' || state.user?.can_add_task)) return true;
      if (!row) return true;
      return row[who] !== false;
    }

    function buildNav() {
      const isAdmin = state.user.role === 'admin';
      const isMis = !isAdmin && (!!state.user.is_mis_executive || /\bmis\b/i.test(`${state.user.department || ''} ${state.user.designation || ''}`));
      const isChirag =
        isAdmin
        || (() => {
          const uname = String(state.user?.username || '').toLowerCase().trim();
          const name = String(state.user?.full_name || '').toLowerCase().trim();
          return uname === 'chirag.s' || uname.startsWith('chirag') || name.includes('chirag');
        })();
      const canAddSite = isAdmin || !!state.user.can_add_site;
      const canAddEmployee = isAdmin || !!state.user.can_add_employee;
      const canAddTask = isAdmin || !!state.user.can_add_task;
      const canResolveTickets = isAdmin || !!state.user.can_resolve_tickets;

      const taskItems = [];
      // Admin always; Permissions “Add task”; or Who sees what grants the role
      if (isAdmin || canAddTask || visOk('add')) {
        taskItems.push({ key: 'add', label: 'Add new task' });
      }
      if (isAdmin) taskItems.push({ key: 'taskbank', label: 'Pre-defined Task List' });
      if (visOk('all') && isAdmin) taskItems.push({ key: 'all', label: 'All delegated tasks' });
      if (visOk('overdue') && isAdmin) taskItems.push({ key: 'overdue', label: 'Overdue tasks' });
      if (visOk('my')) taskItems.push({ key: 'my', label: 'My tasks' });
      // if (visOk('all-task')) taskItems.push({ key: 'all_task', label: 'All Tasks' });
      if (visOk('recurring')) taskItems.push({ key: 'recurring', label: isAdmin ? 'Recurring tasks' : 'My recurring tasks' });
      if (visOk('my')) taskItems.push({ key: 'task-history', label: 'Task History' });

      els.navList.innerHTML = '';
      if (isAdmin) {
        const dashBtn = makeNavButton('dashboard', 'Dashboard');
        dashBtn.classList.add('nav-btn--dashboard');
        els.navList.appendChild(dashBtn);
        els.navList.appendChild(makeNavButton('all-site-deliverables', 'All Site Deliverables'));
      }

      if (taskItems.length) {
        appendCollapsibleNav(
          'Tasks',
          taskItems.map((t) => makeNavButton(t.key, t.label)),
          { collapsed: false, sectionId: 'tasks' }
        );
      }

      const isMdoHead =
        isMdoOfficeUser() &&
        (!!state.user.is_head ||
          /\bhead\b/i.test(String(state.user.designation || '')) ||
          String(state.user.role || '').toLowerCase() === 'head');
      if (visOk('verifications') && (isAdmin || state.user.can_verify || isMis || isMdoHead)) {
        appendCollapsibleNav(
          'Verification',
          [
            makeNavButton('verifications', 'Verification requests'),
          ],
          { collapsed: true, sectionId: 'verification' }
        );
      }

      if (visOk('tickets')) {
        appendCollapsibleNav(
          isMis ? 'MIS — Ticket Tracking' : 'Support',
          [makeNavButton('tickets-open', 'Open Tickets'), makeNavButton('tickets-resolved', 'Resolved Tickets')],
          { collapsed: true, sectionId: 'support' }
        );
      }

      if (!isAdmin && visOk('corrections')) {
        appendCollapsibleNav(
          'Corrections',
          [makeNavButton('corrections', 'Corrections'), makeNavButton('updations', 'Updations')],
          { collapsed: true, sectionId: 'corrections' }
        );
      }

      if (isAdmin && visOk('reschedule-requests') !== false) {
        appendCollapsibleNav(
          'Reschedule',
          [makeNavButton('reschedule-requests', 'Reschedule requests')],
          { collapsed: true, sectionId: 'reschedule' }
        );
      }

      const showAdminBlock = visOk('employees') && (isAdmin || canAddEmployee)
        || visOk('sites') && (isAdmin || canAddSite)
        || visOk('clients') && isAdmin
        || visOk('hierarchy') && isAdmin
        || visOk('project-mgmt') && isAdmin
        || visOk('masterdata') && isAdmin
        || visOk('task-checklist') && isAdmin
        || visOk('permissions') && isAdmin
        || visOk('daily-report') && (isAdmin || isMis)
        || visOk('mis-report') && (isAdmin || isMis)
        || visOk('time-dashboard') && (isAdmin || isMis)
        || visOk('delay-report') && (isAdmin || isMis)
        || visOk('fms') && (isAdmin || isMis)
        || visOk('rating-report')
        || visOk('task-deliverables')
        || isChirag;

      if (showAdminBlock) {
        const adminBtns = [];
        if (visOk('employees') && (isAdmin || canAddEmployee)) adminBtns.push(makeNavButton('employees', 'Manage employees'));
        if (visOk('hierarchy') && isAdmin) {
          adminBtns.push(makeNavButton('hierarchy', 'Org Hierarchy'));
          if (visOk('project-mgmt')) adminBtns.push(makeNavButton('project-mgmt', 'Project management'));
        }
        if (visOk('sites') && (isAdmin || canAddSite)) adminBtns.push(makeNavButton('sites', 'Manage sites'));
        if (visOk('clients') && isAdmin) adminBtns.push(makeNavButton('clients', 'Manage clients'));
        if (visOk('masterdata') && isAdmin) adminBtns.push(makeNavButton('masterdata', 'Departments & task types'));
        if (visOk('task-checklist') && isAdmin) adminBtns.push(makeNavButton('task-checklist', 'Task checklist'));
        if (visOk('permissions') && isAdmin) adminBtns.push(makeNavButton('permissions', 'Permissions'));
        if (visOk('daily-report') && (isAdmin || isMis)) adminBtns.push(makeNavButton('daily-report', 'Daily Report'));
        if (visOk('mis-report') && (isAdmin || isMis)) adminBtns.push(makeNavButton('mis-report', 'MIS Report'));
        if (visOk('time-dashboard') && (isAdmin || isMis)) adminBtns.push(makeNavButton('time-dashboard', 'Work & Verification'));
        if (visOk('delay-report') && (isAdmin || isMis)) adminBtns.push(makeNavButton('delay-report', 'Task Delay Report'));
        if (visOk('delay-report') && (isAdmin || isMis)) adminBtns.push(makeNavButton('emp-report', 'Emp Report'));
        if (visOk('rating-report')) adminBtns.push(makeNavButton('rating-report', 'Rating Report'));
        if (visOk('task-deliverables')) adminBtns.push(makeNavButton('task-deliverables', 'Task Deliverables'));
        //if (isChirag) adminBtns.push(makeNavButton('mdo-delay-report', 'MDO Task Delay Report'));
        if (visOk('fms') && (isAdmin || isMis)) adminBtns.push(makeNavButton('fms', 'FMS tracker'));
        appendCollapsibleNav(
          isMis && !isAdmin ? 'MIS' : 'Administration',
          adminBtns,
          { collapsed: true, sectionId: 'administration' }
        );
      }

      if (isMis && state.user?.role !== 'admin') {
        appendCollapsibleNav(
          'MIS Support',
          [makeNavButton('visibility', 'Who sees what')],
          { collapsed: true, sectionId: 'mis-support' }
        );
      }

      const fileItems = [];
      if (isAdmin ? visOk('drawings') : !!state.user.can_upload_files) {
        fileItems.push(makeNavButton('drawings-add', 'Upload Files'));
      }
      if (isAdmin ? visOk('drawings') : !!state.user.can_view_all_files) {
        fileItems.push(makeNavButton('drawings-all', 'All Files'));
      }
      if (fileItems.length) {
        appendCollapsibleNav(
          'Files',
          fileItems,
          { collapsed: true, sectionId: 'drawings' }
        );
      }

      const reportBtns = [
        makeNavButton('site-report', 'Site Visit Report'),
        makeNavButton('my-reports', 'My Reports'),
      ];
      const canViewMonthlyReport =
        ((isAdmin || isMis) && visOk('monthly-report')) ||
        !!state.user.can_access_monthly_report;
      if (canViewMonthlyReport) {
        reportBtns.push(makeNavButton('monthly-report', 'Monthly Report'));
      }
      if (reportBtns.length) {
        appendCollapsibleNav(
          'Reports',
          reportBtns,
          { collapsed: true, sectionId: 'reports' }
        );
      }

      const leaveBtns = [];
      if (visOk('applyleave')) leaveBtns.push(makeNavButton('applyleave', 'Apply Leave'));
      if (visOk('buddyrequests')) leaveBtns.push(makeNavButton('buddyrequests', 'Buddy requests'));
      if (visOk('leaveapprovals') && isAdmin) leaveBtns.push(makeNavButton('leaveapprovals', 'Leave Approvals'));
      if (leaveBtns.length) {
        appendCollapsibleNav('Leave', leaveBtns, { collapsed: true, sectionId: 'leave' });
      }

      const isHeadUser =
        state.user.role === 'head' ||
        !!state.user.is_head ||
        /\bhead\b|project head|team lead/i.test(`${state.user.designation || ''} ${state.user.department || ''}`);
      if (isHeadUser || isAdmin) {
        appendCollapsibleNav(
          'HR / Hiring',
          [makeNavButton('new-recruitment', 'Hiring requirement')],
          { collapsed: true, sectionId: 'hr-hiring' }
        );
      }
      setupSiteDeliverablesNav();
    }

    const NAV_SECTION_BY_VIEW = {
      add: 'tasks', all: 'tasks', overdue: 'tasks', my: 'tasks', recurring: 'tasks', 'task-history': 'tasks',
      verifications: 'verification',
      'reschedule-requests': 'reschedule',
      employees: 'administration', hierarchy: 'administration', 'project-mgmt': 'administration',
      sites: 'administration', clients: 'administration', masterdata: 'administration', permissions: 'administration',
      'task-checklist': 'administration',
      'daily-report': 'administration', 'mis-report': 'administration',
      'time-dashboard': 'administration', 'delay-report': 'administration', 'emp-report': 'administration', 'emp-report-2': 'administration', 'rating-report': 'administration', 'task-deliverables': 'administration', 'mdo-delay-report': 'administration', fms: 'administration',
      'site-report': 'reports', 'my-reports': 'reports', 'monthly-report': 'reports',
      visibility: 'mis-support',
      applyleave: 'leave', buddyrequests: 'leave', leaveapprovals: 'leave',
      'new-recruitment': 'hr-hiring',
      corrections: 'corrections', updations: 'corrections',
      'tickets-open': 'support', 'tickets-resolved': 'support', tickets: 'support',
      'drawings-add': 'drawings', 'drawings-all': 'drawings',
    };

    function appendCollapsibleNav(title, buttons, { collapsed = true, sectionId } = {}) {
      const wrap = document.createElement('div');
      wrap.className = 'nav-group' + (collapsed ? ' is-collapsed' : '');
      wrap.dataset.section = sectionId || title.toLowerCase();
      const hdr = document.createElement('button');
      hdr.type = 'button';
      hdr.className = 'nav-section-toggle';
      hdr.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      hdr.innerHTML = `<span class="nav-section-toggle-label">${title}</span><span class="nav-section-chev" aria-hidden="true"></span>`;
      const kids = document.createElement('div');
      kids.className = 'nav-group-kids';
      if (collapsed) kids.hidden = true;
      buttons.forEach((b) => kids.appendChild(b));
      hdr.addEventListener('click', (e) => {
        e.stopPropagation();
        const shut = !kids.hidden;
        if (!shut) setNavGroupOpen(wrap, true);
        else setNavGroupOpen(wrap, false);
      });
      wrap.appendChild(hdr);
      wrap.appendChild(kids);
      els.navList.appendChild(wrap);
      updateNavSectionIndicator(wrap);
    }

    function updateNavSectionIndicator(group) {
      const header = group.querySelector('.nav-section-toggle');
      if (!header) return;
      let indicator = header.querySelector('.nav-section-indicator');
      const hasNotifications = !!group.querySelector('.nav-group-kids .nav-badge');

      if (hasNotifications && !indicator) {
        indicator = document.createElement('span');
        indicator.className = 'nav-section-indicator';
        indicator.setAttribute('role', 'img');
        indicator.setAttribute('aria-label', 'New notifications');
        indicator.title = 'New notifications in this section';
        header.querySelector('.nav-section-toggle-label')?.after(indicator);
      } else if (!hasNotifications && indicator) {
        indicator.remove();
      }
    }

    function setNavGroupOpen(group, open, { accordion = false } = {}) {
      if (!group) return;
      if (open && accordion) {
        document.querySelectorAll('#appScreen .nav-group').forEach((g) => {
          if (g === group) return;
          setNavGroupOpen(g, false, { accordion: false });
        });
      }
      const kids = group.querySelector('.nav-group-kids');
      const hdr = group.querySelector('.nav-section-toggle');
      if (kids) kids.hidden = !open;
      group.classList.toggle('is-collapsed', !open);
      hdr?.setAttribute('aria-expanded', open ? 'true' : 'false');
    }

    function ensureNavSectionOpen(viewKey) {
      const sectionId = NAV_SECTION_BY_VIEW[viewKey];
      if (!sectionId) return;
      const group = document.querySelector(`#appScreen .nav-group[data-section="${sectionId}"]`);
      if (!group) return;
      setNavGroupOpen(group, true);
    }

    function makeNavButton(key, label, badge) {
      const btn = document.createElement('button');
      btn.className = 'nav-btn'; btn.dataset.view = key;
      btn.dataset.label = label;
      const iconSpan = document.createElement('span');
      iconSpan.className = 'nav-btn-icon';
      iconSpan.setAttribute('aria-hidden', 'true');
      iconSpan.innerHTML = NAV_ICONS[key] || '';
      btn.appendChild(iconSpan);
      const labelSpan = document.createElement('span');
      labelSpan.className = 'nav-btn-label';
      labelSpan.textContent = label;
      btn.appendChild(labelSpan);
      if (badge != null && badge > 0) {
        const bdg = document.createElement('span');
        bdg.className = 'nav-badge';
        bdg.textContent = badge > 99 ? '99+' : badge;
        btn.appendChild(bdg);
      }
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (key === 'all-site-deliverables') {
          state.siteDeliverablesOpen = true;
          document.querySelectorAll('#siteDeliverablesNav [data-deliverable-target]').forEach((item) => {
            item.classList.remove('active');
            item.setAttribute('aria-selected', 'false');
          });
        } else {
          state.siteDeliverablesOpen = false;
        }
        switchView(key, key === 'all-site-deliverables');
        // On mobile, auto-close the sidebar after selecting a menu item.
        if (isMobileNav()) closeSidebar();
        requestAnimationFrame(scrollTaskflowToTop);
      });
      return btn;
    }

    function setupSiteDeliverablesNav() {
      const bar = document.getElementById('siteDeliverablesNav');
      if (!bar || bar.dataset.tfBound === '1') return;
      bar.dataset.tfBound = '1';

      const track = bar.querySelector('.site-deliverables-nav-track');
      if (!track) return;
      const siteSelect = document.getElementById('siteDeliverablesSite');
      let folderTypesForNav = Array.isArray(window.__tfDeliverableFolderTypes)
        ? window.__tfDeliverableFolderTypes
        : [];
      let folderTypeCountDetail = window.__tfDeliverableFolderTypeCounts || null;
      let reportCountDetail = window.__tfDeliverableReportCounts || null;

      const updateSiteOptions = (sites) => {
        if (!siteSelect || !Array.isArray(sites)) return;
        const selected = siteSelect.value;
        siteSelect.replaceChildren(new Option('All Sites', ''));
        sites.forEach((site) => siteSelect.add(new Option(site, site)));
        siteSelect.value = sites.includes(selected) ? selected : '';
      };
      const renderFolderTypeOptions = () => {
        track.querySelectorAll('[data-deliverable-folder-type]').forEach((button) => button.remove());
        const selectedSite = siteSelect?.value || '';
        if (!folderTypeCountDetail || folderTypeCountDetail.site !== selectedSite) return;
        const seen = new Set();
        folderTypesForNav.forEach((folderType) => {
          const name = String(folderType?.name || '').trim();
          const key = name.toLowerCase();
          if (!name || seen.has(key)) return;
          const countRow = folderTypeCountDetail.counts?.find((item) =>
            (item.id && folderType.id && String(item.id) === String(folderType.id)) ||
            String(item.name || '').trim().toLowerCase() === key
          );
          if (!Number(countRow?.count)) return;
          seen.add(key);
          const button = document.createElement('button');
          button.type = 'button';
          button.setAttribute('role', 'tab');
          button.setAttribute('aria-selected', 'false');
          button.dataset.deliverableTarget = 'site-deliverable-folder-type';
          button.dataset.deliverableFolderType = '';
          button.dataset.folderTypeId = String(folderType.id);
          button.dataset.folderType = name;
          button.textContent = name;
          track.append(button);
        });
      };
      const renderReportCategoryOptions = () => {
        const selectedSite = siteSelect?.value || '';
        const detailMatchesSite = reportCountDetail &&
          String(reportCountDetail.site || '') === selectedSite;
        track.querySelectorAll('[data-report-category]').forEach((button) => {
          button.hidden = !detailMatchesSite ||
            !Number(reportCountDetail.counts?.[button.dataset.reportCategory]);
        });
      };
      const updateFolderTypeOptions = (folderTypes) => {
        if (!Array.isArray(folderTypes)) return;
        folderTypesForNav = folderTypes;
        renderFolderTypeOptions();
      };
      window.addEventListener('tf-site-deliverable-sites', (event) => {
        updateSiteOptions(event.detail);
      });
      window.addEventListener('tf-site-deliverable-folder-types', (event) => {
        updateFolderTypeOptions(event.detail);
      });
      window.addEventListener('tf-site-deliverable-folder-type-counts', (event) => {
        const detail = event.detail;
        if (!detail || String(detail.site || '') !== String(siteSelect?.value || '')) return;
        folderTypeCountDetail = detail;
        renderFolderTypeOptions();
      });
      window.addEventListener('tf-site-deliverable-report-count', (event) => {
        const detail = event.detail;
        if (
          !detail ||
          !['dpr', 'wpr', 'svr'].includes(detail.type) ||
          String(detail.site || '') !== String(siteSelect?.value || '')
        ) return;
        const currentCounts = reportCountDetail &&
          String(reportCountDetail.site || '') === String(detail.site || '')
          ? reportCountDetail.counts || {}
          : {};
        reportCountDetail = {
          site: detail.site || '',
          counts: { ...currentCounts, [detail.type]: detail.count },
        };
        window.__tfDeliverableReportCounts = reportCountDetail;
        renderReportCategoryOptions();
      });
      updateSiteOptions(window.__tfDeliverableSiteNames);
      if (folderTypeCountDetail &&
        String(folderTypeCountDetail.site || '') !== String(siteSelect?.value || '')) {
        folderTypeCountDetail = null;
      }
      if (reportCountDetail &&
        String(reportCountDetail.site || '') !== String(siteSelect?.value || '')) {
        reportCountDetail = null;
      }
      updateFolderTypeOptions(window.__tfDeliverableFolderTypes);
      renderReportCategoryOptions();
      siteSelect?.addEventListener('change', () => {
        allFilesSelectedSite = siteSelect.value;
        folderTypeCountDetail = null;
        reportCountDetail = null;
        window.__tfDeliverableReportCounts = null;
        renderFolderTypeOptions();
        renderReportCategoryOptions();
        window.dispatchEvent(new CustomEvent('tf-site-deliverable-site-change', {
          detail: siteSelect.value,
        }));
        const filesView = document.getElementById('view-drawings-all');
        if (filesView && !filesView.hidden) renderAllFiles();
      });

      bar.addEventListener('click', (event) => {
        const button = event.target.closest('[data-deliverable-target]');
        if (!button || bar.dataset.dragged === '1') {
          bar.dataset.dragged = '';
          return;
        }
        state.siteDeliverablesOpen = true;
        document.querySelectorAll('#siteDeliverablesNav [data-deliverable-target]').forEach((item) => {
          const active = item === button;
          item.classList.toggle('active', active);
          item.setAttribute('aria-selected', String(active));
        });

        if (button.dataset.reportTab) {
          window.dispatchEvent(new CustomEvent('tf-site-deliverable-report', {
            detail: button.dataset.reportTab,
          }));
        }
        allFilesDeliverableFilter = button.dataset.deliverableTarget === 'drawings-all'
          ? button.dataset.fileCategory || ''
          : '';
        allFilesDeliverableFolderType = button.dataset.deliverableTarget === 'drawings-all'
          ? button.dataset.folderType || ''
          : '';
        const typeFilter = document.getElementById('allFilesTypeFilter');
        if (typeFilter) typeFilter.value = '';
        if (button.dataset.deliverableTarget === 'site-deliverable-folder-type') {
          window.dispatchEvent(new CustomEvent('tf-site-deliverable-folder-type-open', {
            detail: {
              id: button.dataset.folderTypeId,
              name: button.dataset.folderType,
            },
          }));
        }
        if (button.dataset.deliverableTarget === 'site-deliverable-monthly-reports') {
          window.dispatchEvent(new Event('tf-site-deliverable-monthly-reports-open'));
        }
        if (button.dataset.deliverableTarget === 'site-deliverable-photos') {
          window.dispatchEvent(new Event('tf-site-deliverable-photos-open'));
        }
        if (button.dataset.deliverableTarget === 'site-deliverable-drawings') {
          window.dispatchEvent(new Event('tf-site-deliverable-drawings-open'));
        }
        switchView(button.dataset.deliverableTarget, true);
      });

      bar.addEventListener('wheel', (event) => {
        if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
          track.scrollLeft += event.deltaY;
          event.preventDefault();
        }
      }, { passive: false });

      let pointerStartX = 0;
      let scrollStart = 0;
      let dragging = false;
      track.addEventListener('pointerdown', (event) => {
        if (event.pointerType !== 'mouse' || event.button !== 0) return;
        pointerStartX = event.clientX;
        scrollStart = track.scrollLeft;
        dragging = false;
      });
      track.addEventListener('pointermove', (event) => {
        if (event.pointerType !== 'mouse' || !event.buttons) return;
        const distance = event.clientX - pointerStartX;
        if (!dragging && Math.abs(distance) < 5) return;
        dragging = true;
        bar.dataset.dragged = '1';
        track.classList.add('is-dragging');
        track.scrollLeft = scrollStart - distance;
        event.preventDefault();
      });
      const stopDragging = () => {
        if (!dragging) return;
        dragging = false;
        track.classList.remove('is-dragging');
        window.setTimeout(() => { bar.dataset.dragged = ''; }, 0);
      };
      track.addEventListener('pointerup', stopDragging);
      track.addEventListener('pointercancel', stopDragging);
      track.addEventListener('pointerleave', stopDragging);
    }

    // Updates badge on an existing nav button (or creates one if missing)
    function setNavBadge(viewKey, count) {
      if (viewKey === 'team-chat') {
        const top = document.getElementById('topChatBadge');
        if (top) {
          if (!count || count <= 0) {
            top.hidden = true;
            top.textContent = '';
          } else {
            top.hidden = false;
            top.textContent = count > 99 ? '99+' : String(count);
          }
        }
      }
      const btn = document.querySelector(`.nav-btn[data-view="${viewKey}"]`);
      if (!btn) return;
      let bdg = btn.querySelector('.nav-badge');
      if (!count || count <= 0) {
        if (bdg) bdg.remove();
        const group = btn.closest('.nav-group');
        if (group) updateNavSectionIndicator(group);
        return;
      }
      if (!bdg) {
        bdg = document.createElement('span');
        bdg.className = 'nav-badge';
        btn.appendChild(bdg);
      }
      bdg.textContent = count > 99 ? '99+' : count;
      const group = btn.closest('.nav-group');
      if (group) updateNavSectionIndicator(group);
    }

    function maybeShowActionReminder(leaveCount, buddyCount) {
      if (actionReminderHandled || (leaveCount < 1 && buddyCount < 1)) return;
      actionReminderHandled = true;
      document.getElementById('taskflowActionReminder')?.remove();

      const backdrop = document.createElement('div');
      backdrop.id = 'taskflowActionReminder';
      backdrop.className = 'tf-action-reminder-backdrop';
      backdrop.innerHTML = `
        <section class="tf-action-reminder" role="dialog" aria-modal="true" aria-labelledby="tf-action-reminder-title" aria-describedby="tf-action-reminder-message">
          <div class="tf-action-reminder-icon" aria-hidden="true">!</div>
          <h2 id="tf-action-reminder-title">Pending items need your attention</h2>
          <p id="tf-action-reminder-message"></p>
          <div class="tf-action-reminder-actions">
            <button type="button" class="tf-action-reminder-later">Remind me later</button>
            <button type="button" class="tf-action-reminder-confirm">Take Action</button>
          </div>
        </section>`;
      const parts = [];
      if (leaveCount > 0) parts.push(`${leaveCount} pending leave ${leaveCount === 1 ? 'approval' : 'approvals'}`);
      if (buddyCount > 0) parts.push(`${buddyCount} buddy ${buddyCount === 1 ? 'request' : 'requests'}`);
      backdrop.querySelector('#tf-action-reminder-message').textContent = `${parts.join(' and ')} need your attention.`;
      backdrop.querySelector('.tf-action-reminder-later').addEventListener('click', () => backdrop.remove());
      backdrop.querySelector('.tf-action-reminder-confirm').addEventListener('click', () => {
        backdrop.remove();
        switchView(leaveCount > 0 ? 'leaveapprovals' : 'buddyrequests');
      });
      document.body.appendChild(backdrop);
    }

    function setupTopbarQuick() {
      const isAdmin = state.user?.role === 'admin';
      const dip = document.getElementById('topDipBotBtn');
      const chat = document.getElementById('topChatBtn');
      const mom = document.getElementById('topMomBtn');
      const cal = document.getElementById('topCalBtn');
      if (dip) {
        dip.hidden = !visOk('ai-bot') || !isAdmin;
        dip.onclick = () => switchView('ai-bot');
      }
      if (chat) {
        chat.hidden = !visOk('team-chat');
        chat.onclick = () => switchView('team-chat');
      }
      if (mom) {
        mom.hidden = !visOk('meetings');
        mom.onclick = () => switchView('meetings');
      }
      if (cal) {
        cal.hidden = !visOk('calendar') || !!isAdmin;
        cal.onclick = () => switchView('calendar');
      }
    }

    // Poll badge counts from the API and update nav
    async function refreshNavBadges() {
      try {
        // HR uses /hr portal — do not hammer TaskFlow APIs in the background
        const roleLc = String(state.user?.role || '').toLowerCase();
        if (roleLc === 'hr') return;

        if (state.user?.role !== 'admin') {
          // Employee: my tasks (pending), corrections, updations, verifications
          const myTasks = await api('/tasks/my');
          const leaveHoldSignature = JSON.stringify((myTasks || []).map((task) => [
            String(task.id),
            leaveTaskHoldEvents(task).map((event) => [
              event.leave_id,
              event.held_at,
              event.resume_at,
            ]),
          ]));
          if (leaveHoldSignature !== _myLeaveHoldSignature) {
            _myLeaveHoldSignature = leaveHoldSignature;
            if (state.activeView === 'my') {
              officeMyAllTasks = Array.isArray(myTasks) ? myTasks : [];
              scheduleLeaveHoldTransitionRefresh(officeMyAllTasks);
              paintOfficeMyTasks();
            }
          }
          const pending = myTasks.filter(t => t.status === 'Pending' || t.status === 'In Progress').length;
          const corrections = myTasks.filter(t => t.verification_status === 'Verification Rejected').length;
          const updations = myTasks.filter(hasPendingUpdation).length;
          setNavBadge('my', pending);
          setNavBadge('corrections', corrections);
          setNavBadge('updations', updations);

          // Verifications (if verifier)
          if (state.user?.can_verify) {
            const verifs = await api('/tasks/verifications');
            setNavBadge('verifications', verifs.length);
          }

          // Reschedule requests are admin-only (approve/reject). Emp requests
          // from the task menu and does not get a requests inbox.
          setNavBadge('reschedule-requests', 0);

          // My recurring tasks — count of instances still outstanding (today's
          // due instance plus any backlog that hasn't been marked Completed yet)
          const myRecurring = await api('/recurring-tasks/my').catch(() => []);
          const recurringPending = myRecurring.filter(t => {
            const st = t.instance?.status;
            return st !== 'Completed' && st !== 'NotApplicable';
          }).length;
          setNavBadge('recurring', recurringPending);

          // Open tickets
          const tickets = await api('/tickets').catch(() => []);
          const openTickets = tickets.filter(t => t.status === 'Open').length;
          setNavBadge('tickets-open', openTickets);

          const buddyReqs = await api('/leaves/buddy-requests').catch(() => []);
          setNavBadge('buddyrequests', buddyReqs.length);
          maybeShowActionReminder(0, buddyReqs.length);

          const chatUnreadEmp = await api('/bot/chats/unread-total').catch(() => ({ total: 0 }));
          setNavBadge('team-chat', chatUnreadEmp?.total || 0);
        } else {
          // Admin: all tasks pending, overdue (delegated + recurring), verifications, open tickets
          const allTasks = await api('/tasks/all');
          const now = new Date(); 
          // Open delegated work: Pending + In Progress + ticket/verify queues
          const pendingCount = allTasks.filter((t) => {
            const st = String(t.status || '');
            const vs = String(t.verification_status || '');
            if (st === 'Completed' || st === 'Rejected') return false;
            if (vs === 'Verified') return false;
            return true;
          }).length;
          const overdueCount = allTasks.filter((t) => isDelegatedOverdueTask(t, now)).length;

          const recurringAll = await api('/recurring-tasks/all').catch(() => []);
          const overdueRecurringCount = recurringAll.filter(t => t.is_overdue).length;

          setNavBadge('all', pendingCount);
          setNavBadge('overdue', overdueCount + overdueRecurringCount);

          // Admin's own "My tasks" — delegated + own recurring pending
          const myTasks = await api('/tasks/my').catch(() => []);
          const myPending = myTasks.filter(t => t.status === 'Pending' || t.status === 'In Progress').length;
          const myRecurringAdmin = await api('/recurring-tasks/my').catch(() => []);
          const myRecurringPending = (myRecurringAdmin || []).filter((t) => {
            const st = t.instance?.status;
            return st !== 'Completed' && st !== 'NotApplicable';
          }).length;
          setNavBadge('my', myPending + myRecurringPending);

          // Verifications where THIS admin is the chosen verifier (admins can be
          // picked as a verifier too — see /master/verifiers). This was missing
          // before, so the badge never showed up for admins even when tasks were
          // sitting in their verification queue.
          const adminVerifs = await api('/tasks/verifications').catch(() => []);
          setNavBadge('verifications', adminVerifs.length);

          // Reschedule requests awaiting admin decision (API already Pending-only)
          const reschedReqs = await api('/tasks/reschedule-requests?status=Pending').catch(() => []);
          setNavBadge('reschedule-requests', reschedReqs.length);

          // Open tickets
          const tickets = await api('/tickets').catch(() => []);
          const openTickets = tickets.filter(t => t.status === 'Open').length;
          setNavBadge('tickets-open', openTickets);

          // Pending leave requests awaiting approval
          const pendingLeaves = await api('/leaves/all?status=Pending').catch(() => []);
          const coverItems = await api('/leaves/unresolved-covers').catch(() => []);
          setNavBadge('leaveapprovals', pendingLeaves.length + (Array.isArray(coverItems) ? coverItems.length : 0));

          const buddyReqs = await api('/leaves/buddy-requests').catch(() => []);
          setNavBadge('buddyrequests', buddyReqs.length);
          maybeShowActionReminder(
            pendingLeaves.length + (Array.isArray(coverItems) ? coverItems.length : 0),
            buddyReqs.length,
          );

          const chatUnreadAdmin = await api('/bot/chats/unread-total').catch(() => ({ total: 0 }));
          setNavBadge('team-chat', chatUnreadAdmin?.total || 0);
        }

        const alerts = await api('/bot/alerts').catch(() => []);
        const unreadMeet = (alerts || []).filter((a) => !a.is_read && /^Meeting started/i.test(String(a.title || '')));
        setNavBadge('meetings', unreadMeet.length);
        if (!window._seenMeetAlerts) window._seenMeetAlerts = new Set();
        unreadMeet.forEach((a) => {
          if (window._seenMeetAlerts.has(a.id)) return;
          window._seenMeetAlerts.add(a.id);
          const age = Date.now() - new Date(a.created_at || 0).getTime();
          if (Number.isFinite(age) && age < 3 * 60 * 1000) fireSystemNotify(a.title, a.body);
        });
      } catch (e) { /* silently fail — badges are non-critical */ }
    }

    function switchView(viewKey, keepSiteDeliverables = false) {
      if (viewKey !== 'all-site-deliverables' && !keepSiteDeliverables) {
        state.siteDeliverablesOpen = false;
      }
      if (viewKey === 'dashboard' && state.user?.role !== 'admin') {
        switchView('my');
        return;
      }
      if (viewKey === 'task-deliverables' && !visOk('task-deliverables')) {
        showToast('Task Deliverables is hidden for your role. Ask MIS to enable it in "Who sees what".', 'error');
        return;
      }
      if (viewKey === 'taskbank' && state.user?.role !== 'admin') {
        showToast('Pre-defined Task List is only available to admins', 'error');
        return;
      }
      // DIP Bot is admin-only
      if (viewKey === 'visibility') {
        const misOnly = state.user?.role !== 'admin' && (
          !!state.user?.is_mis_executive || /\bmis\b/i.test(`${state.user?.department || ''} ${state.user?.designation || ''}`)
        );
        if (!misOnly) {
          showToast('Who sees what is only for MIS Support', 'error');
          return;
        }
      }
      state.activeView = viewKey;
      window.__tfActiveView = viewKey;
      const deliverablesBar = document.getElementById('siteDeliverablesNav');
      if (deliverablesBar) deliverablesBar.hidden = !state.siteDeliverablesOpen;
      els.appScreen?.classList.toggle('site-deliverables-open', !!state.siteDeliverablesOpen);
      ensureNavSectionOpen(viewKey);
      document.querySelectorAll('.view').forEach((v) => { v.hidden = true; });

      // tickets-open and tickets-resolved share the same view-tickets section
      const htmlKey = (viewKey === 'tickets-open' || viewKey === 'tickets-resolved') ? 'tickets' : viewKey;
      const viewEl = document.getElementById(`view-${htmlKey}`);
      if (viewEl) viewEl.hidden = false;

      document.querySelectorAll('.nav-btn').forEach((b) => {
        b.classList.toggle(
          'active',
          b.dataset.view === viewKey ||
            (b.dataset.view === 'all-site-deliverables' && !!state.siteDeliverablesOpen)
        );
      });
      if (viewKey === 'all-site-deliverables') {
        const overview = document.getElementById('view-all-site-deliverables');
        if (overview) overview.hidden = false;
      }
      if (viewKey === 'dashboard') loadDashboard();
      if (viewKey === 'add') loadMasterData();
      if (viewKey === 'taskbank') loadTaskBank();
      if (viewKey === 'all') loadAllTasks();
      if (viewKey === 'my') {
        loadMyTasks();
        window.dispatchEvent(new CustomEvent('tf-view-my-open'));
      }
      if (viewKey === 'overdue') loadOverdueTasks();
      if (viewKey === 'employees') loadEmployees();
      if (viewKey === 'hierarchy') loadHierarchy();
      if (viewKey === 'sites') loadSites();
      if (viewKey === 'clients') loadClients();
      if (viewKey === 'masterdata') loadMasterDataView();
      if (viewKey === 'task-checklist') window.dispatchEvent(new Event(TASK_CHECKLIST_OPEN_EVENT));
      if (viewKey === 'permissions') loadPermissions();
      if (viewKey === 'visibility') { loadVisibility(); loadReminderSettings(); }
      if (viewKey === 'verifications') loadVerifications();
      if (viewKey === 'reschedule-requests') loadRescheduleRequests();
      if (viewKey === 'tickets') loadTickets();
      if (viewKey === 'tickets-open') loadTicketsFiltered('Open');
      if (viewKey === 'tickets-resolved') loadTicketsFiltered('Resolved');
      if (viewKey === 'corrections') loadCorrections();
      if (viewKey === 'updations') loadUpdations();
      if (viewKey === 'recurring') loadRecurringView();
      if (viewKey === 'task-history') loadTaskHistory();
      if (viewKey === 'applyleave') loadMyLeaves();
      if (viewKey === 'buddyrequests') loadBuddyRequests();
      if (viewKey === 'leaveapprovals') { loadLeaveApprovals(); checkLeaveCoverAlerts(); }
      if (viewKey === 'new-recruitment') loadHrRecruitmentMine();
      if (viewKey === 'drawings-add') renderDrawingAddView();
      if (viewKey === 'drawings-all') loadAllFiles();
      if (viewKey === 'daily-report') loadDailyReport();
      if (viewKey === 'mis-report') loadMisReport();
      if (viewKey === 'time-dashboard') loadTimeDashboard();
      if (viewKey === 'delay-report') loadDelayReport();
      if (viewKey === 'emp-report') loadEmpReport();
      if (viewKey === 'emp-report-2') loadEmpReport2();
      if (viewKey === 'rating-report') loadRatingReport();
      if (viewKey === 'task-deliverables') loadTaskDeliverables();
      //if (viewKey === 'mdo-delay-report') loadMdoDelayReport();
      if (viewKey === 'fms') loadFms();
      if (viewKey === 'ai-bot') loadAiBot();
      if (viewKey === 'team-chat') loadTeamChat();
      if (viewKey === 'meetings') loadMeetings();
      if (viewKey === 'calendar') loadCalendar();
      if (viewKey === 'project-mgmt') loadProjectMgmt();
    }

    // ─── master data (admin) ─────────────────────────────────────────────────────
    function normDeptName(s) {
      return String(s || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
    }

    /** Employees whose users.department text matches the selected departments.name */
    function employeesForDepartmentId(deptId) {
      const all = state.master.employees || [];
      if (!deptId) return [];
      const dept = (state.master.departments || []).find((d) => d.id === deptId);
      if (!dept) return [];
      const target = normDeptName(dept.name);
      return all.filter((e) => normDeptName(e.department) === target);
    }

    function syncTaskEmployeeDropdown() {
      if (!els.fEmployee) return;
      const deptId = els.fDepartment?.value || '';
      let list = employeesForDepartmentId(deptId);
      list = [...list].sort((a, b) =>
        String(a.full_name || '').localeCompare(String(b.full_name || ''), undefined, { sensitivity: 'base' })
      );
      const prev = els.fEmployee.value;
      fillSelect(els.fEmployee, list, {
        placeholder: deptId
          ? list.length
            ? 'Select employee'
            : 'No employees in this department'
          : 'Select department first',
        labelKey: 'full_name',
      });
      if (prev && list.some((e) => e.id === prev)) {
        els.fEmployee.value = prev;
      }
    }

    function syncFilterEmployeeDropdown() {
      if (!els.filterEmployee) return;
      const deptId = els.filterDepartment?.value || '';
      const list = deptId ? employeesForDepartmentId(deptId) : state.master.employees || [];
      const prev = els.filterEmployee.value;
      fillSelect(els.filterEmployee, list, {
        placeholder: deptId
          ? list.length
            ? 'All employees in dept'
            : 'No employees in this department'
          : 'All employees',
        labelKey: 'full_name',
      });
      if (prev && list.some((e) => e.id === prev)) els.filterEmployee.value = prev;
    }

    function syncOverdueEmployeeDropdown() {
      if (!els.overdueFilterEmployee) return;
      const list = state.master.employees || [];
      const prev = els.overdueFilterEmployee.value;
      fillSelect(els.overdueFilterEmployee, list, {
        placeholder: 'All employees',
        labelKey: 'full_name',
      });
      if (prev && list.some((e) => e.id === prev)) els.overdueFilterEmployee.value = prev;
    }

    function syncRecurringEmployeeDropdown() {
      const empSel = recEls.employee?.();
      const deptSel = recEls.department?.();
      if (!empSel) return;
      const deptId = deptSel?.value || '';
      const list = employeesForDepartmentId(deptId);
      const prev = empSel.value;
      fillSelect(empSel, list, {
        placeholder: deptId
          ? list.length
            ? 'Select Employee'
            : 'No employees in this department'
          : 'Select department first',
        labelKey: 'full_name',
      });
      if (prev && list.some((e) => e.id === prev)) empSel.value = prev;
    }

    async function loadMasterData() {
      try {
        const [departments, projects, taskTypes, employees] = await Promise.all([
          api('/master/departments'), api('/master/projects'),
          api('/master/task-types'), api('/master/employees')
        ]);
        state.master = {
          departments: sortByLabel(departments),
          projects: sortByLabel(projects),
          taskProjects: sortByLabel((projects || []).filter((project) => !project.parent_site_id)),
          taskTypes: sortByLabel(taskTypes),
          employees: sortByLabel((employees || []).filter((e) => !isClientUserRow(e)), 'full_name'),
        };
        fillSelect(els.fDepartment, state.master.departments, { placeholder: 'Select department' });
        fillSelect(els.fProject, state.master.taskProjects, { placeholder: 'Select project' });
        fillSelect(els.fTaskType, state.master.taskTypes, { placeholder: 'Select task type' });
        fillSelect(els.filterDepartment, state.master.departments, { placeholder: 'All departments' });
        // Sites are the top-level projects in the site/project hierarchy. The
        // option value is the site NAME, so task filtering can match by name
        // even when a task points at one of the site's child projects.
        fillSelect(els.filterSite, state.master.taskProjects, { placeholder: 'All sites', valueKey: 'name' });
        fillSitePeopleDropdowns(state.master.employees);
        syncTaskEmployeeDropdown();
        syncFilterEmployeeDropdown();
        syncOverdueEmployeeDropdown();
        fillRecurringDropdowns();
      } catch (err) { showToast(err.message, 'error'); }
    }
    // 17 july 2026
    els.fDepartment?.addEventListener('change', () => {
      const dept = state.master.departments.find(d => d.id === els.fDepartment.value);
      const isMdoOffice = dept && dept.name === 'MDO OFFICE';
      els.fProject.required = !isMdoOffice;
      const reqStar = document.getElementById('f-project-req');
      if (reqStar) reqStar.style.display = isMdoOffice ? 'none' : 'inline';
      syncTaskEmployeeDropdown();
    });

    els.filterDepartment?.addEventListener('change', () => {
      syncFilterEmployeeDropdown();
    });


    async function refreshEmployeeDropdowns() {
      try {
        const employees = sortByLabel(
          (await api('/master/employees')).filter((e) => !isClientUserRow(e)),
          'full_name'
        );
        state.master.employees = employees;
        syncTaskEmployeeDropdown();
        syncFilterEmployeeDropdown();
        syncOverdueEmployeeDropdown();
        syncRecurringEmployeeDropdown();
        fillSitePeopleDropdowns(employees, {
          team_leader_ids: selectedValues(els.siteIncharge),
          site_incharge_id: els.siteEngineer?.value,
          coordinator_id: els.siteCoordinator?.value,
          back_office_responsible_id: els.siteBackOfficeResponsible?.value,
          project_office_head_id: els.siteProjectOfficeHead?.value,
          pc_id: els.sitePc?.value,
        });
        // Reporting Head — optional field on the employee form. Add form shows everyone;
        // Edit form additionally excludes the employee being edited (can't report to self).
        fillSelect(els.empReportingHead, employees, { placeholder: '— None (Top level) —', labelKey: 'full_name' });
      } catch (err) { showToast(err.message, 'error'); }
    }

    // ─── Add New Task ────────────────────────────────────────────────────────────

    // Live preview of the actual completion deadline while assigning a task —
    // reuses the same office-hours-aware calculator (9:30 AM–6:30 PM, 1–2 PM
    // lunch excluded, Sundays skipped) that's already used to show deadlines
    // everywhere else in the app, so what the admin sees here always matches
    // what employees/verifiers see later on the task itself.
    function updateTaskDeadlinePreview() {
      const previewEl = document.getElementById('f-deadline-preview');
      if (!previewEl) return;
      const hoursRaw = document.getElementById('f-hours').value;
      const dateRaw = document.getElementById('f-targetdate').value;

      if (!dateRaw) {
        previewEl.innerHTML = '';
        return;
      }
      const hours = hoursRaw === '' ? null : Number(hoursRaw);
      if (hours == null || Number.isNaN(hours) || hours <= 0) {
        previewEl.innerHTML = `Starts <strong>${escapeHtml(fmtDateOnly(dateRaw))}</strong> — add hours to see the calculated completion deadline.`;
        return;
      }
      const due = addWorkingHours(dateRaw, hours);
      previewEl.innerHTML = `⏱ With <strong>${hours}h</strong> of working time starting <strong>${escapeHtml(fmtDateOnly(dateRaw))}</strong>, this task is due by <strong>${escapeHtml(fmtDate(due.toISOString()))}</strong>.`;
    }
    document.getElementById('f-hours')?.addEventListener('input', updateTaskDeadlinePreview);
    document.getElementById('f-targetdate')?.addEventListener('input', updateTaskDeadlinePreview);
    updateTaskDeadlinePreview();

    els.addTaskForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideFormMsg(els.addTaskMsg);
      if (!els.fDepartment.value || !els.fEmployee.value || !els.fTaskType.value) {
        showFormMsg(els.addTaskMsg, 'Please fill in all required fields');
        return;
      }
      await openAssignCheckpointGate();
    });

    async function actuallyAssignTask(cpLabels) {
      const formData = new FormData();
      formData.append('department_id', els.fDepartment.value);
      formData.append('assigned_to', els.fEmployee.value);
      formData.append('project_id', els.fProject.value);
      formData.append('task_type_id', els.fTaskType.value);
      formData.append('description', document.getElementById('f-description').value);
      formData.append('hours_to_complete', document.getElementById('f-hours').value);
      formData.append('target_date', document.getElementById('f-targetdate').value);
      formData.append('priority', document.getElementById('f-priority').value);
      formData.append('rescheduling_possible', document.getElementById('f-reschedule').value);
      const attachment = document.getElementById('f-attachment').files[0];
      const voiceNote = document.getElementById('f-voicenote').files[0];
      if (attachment) formData.append('attachment', attachment);
      if (voiceNote) formData.append('voice_note', voiceNote);
      if (cpLabels.length) formData.append('checkpoints', JSON.stringify(cpLabels));
      const created = await api('/tasks', { method: 'POST', body: formData, isForm: true });
      if (cpLabels.length && created?.id && !(created.checkpoints || []).length && !created.checkpoint_error) {
        try {
          await api(`/tasks/${created.id}/checkpoints`, {
            method: 'POST',
            body: { labels: cpLabels, task_type_id: els.fTaskType.value },
          });
        } catch (_) { /* table missing — task is still assigned */ }
      }
      showToast('Task assigned ✅', 'success');
      els.addTaskForm.reset();
      document.getElementById('f-priority').value = 'Medium';
      document.getElementById('f-reschedule').value = 'false';
      updateTaskDeadlinePreview();
    }

    function toggleInlineAdd(rowId) {
      const row = document.getElementById(rowId);
      if (!row) return;
      row.hidden = !row.hidden;
      if (!row.hidden) row.querySelector('input')?.focus();
    }

    document.getElementById('f-add-dept')?.addEventListener('click', () => toggleInlineAdd('f-add-dept-row'));
    document.getElementById('f-add-project')?.addEventListener('click', () => toggleInlineAdd('f-add-project-row'));
    document.getElementById('f-add-tasktype')?.addEventListener('click', () => toggleInlineAdd('f-add-tasktype-row'));

    document.getElementById('f-save-dept')?.addEventListener('click', async () => {
      const input = document.getElementById('f-new-dept');
      const name = (input?.value || '').trim();
      if (!name) return showToast('Enter a department name', 'error');
      try {
        const created = await api('/master/departments', { method: 'POST', body: { name } });
        await loadMasterData();
        if (els.fDepartment) els.fDepartment.value = created.id;
        els.fDepartment?.dispatchEvent(new Event('change'));
        if (input) input.value = '';
        const row = document.getElementById('f-add-dept-row');
        if (row) row.hidden = true;
        showToast('Department added', 'success');
      } catch (err) { showToast(err.message, 'error'); }
    });

    document.getElementById('f-save-project')?.addEventListener('click', async () => {
      const input = document.getElementById('f-new-project');
      const name = (input?.value || '').trim();
      if (!name) return showToast('Enter a project name', 'error');
      try {
        const created = await api('/master/projects', { method: 'POST', body: { name } });
        await loadMasterData();
        if (els.fProject) els.fProject.value = created.id;
        if (input) input.value = '';
        const row = document.getElementById('f-add-project-row');
        if (row) row.hidden = true;
        showToast('Project added', 'success');
      } catch (err) { showToast(err.message, 'error'); }
    });

    document.getElementById('f-save-tasktype')?.addEventListener('click', async () => {
      const input = document.getElementById('f-new-tasktype');
      const name = (input?.value || '').trim();
      if (!name) return showToast('Enter a task type name', 'error');
      try {
        const created = await api('/master/task-types', { method: 'POST', body: { name } });
        await loadMasterData();
        if (els.fTaskType) els.fTaskType.value = created.id;
        if (input) input.value = '';
        const row = document.getElementById('f-add-tasktype-row');
        if (row) row.hidden = true;
        showToast('Task type added', 'success');
        openTypeCheckpointEditModal(created.id, created.name || name);
      } catch (err) { showToast(err.message, 'error'); }
    });

    let _typeCpEditId = null;
    function addTypeCpEditRow(value = '') {
      const list = document.getElementById('typeCpEditList');
      if (!list) return;
      const row = document.createElement('div');
      row.className = 'checkpoint-row';
      row.innerHTML = `
        <input type="text" class="checkpoint-input type-cp-edit-input" placeholder="Checkpoint label…" value="${escapeHtml(value)}" />
        <button type="button" class="ghost-btn-text type-cp-edit-remove">Remove</button>
      `;
      row.querySelector('.type-cp-edit-remove').addEventListener('click', () => row.remove());
      list.appendChild(row);
      row.querySelector('input')?.focus();
    }
    function openTypeCheckpointEditModal(typeId, typeName) {
      _typeCpEditId = typeId;
      const modal = document.getElementById('typeCpEditModal');
      const title = document.getElementById('typeCpEditTitle');
      const list = document.getElementById('typeCpEditList');
      const msg = document.getElementById('typeCpEditMsg');
      if (title) title.textContent = `Add checkpoints — ${typeName || 'task type'}`;
      if (list) list.innerHTML = '';
      if (msg) { msg.hidden = true; msg.textContent = ''; }
      addTypeCpEditRow();
      if (modal) modal.hidden = false;
    }
    function closeTypeCpEditModal() {
      const modal = document.getElementById('typeCpEditModal');
      if (modal) modal.hidden = true;
      _typeCpEditId = null;
    }
    document.getElementById('typeCpEditAdd')?.addEventListener('click', () => addTypeCpEditRow());
    document.getElementById('closeTypeCpEditModal')?.addEventListener('click', closeTypeCpEditModal);
    document.getElementById('cancelTypeCpEditModal')?.addEventListener('click', closeTypeCpEditModal);
    document.getElementById('saveTypeCpEditModal')?.addEventListener('click', async () => {
      const msg = document.getElementById('typeCpEditMsg');
      const labels = [...document.querySelectorAll('#typeCpEditList .type-cp-edit-input')]
        .map((el) => el.value.trim())
        .filter(Boolean);
      if (!_typeCpEditId) return closeTypeCpEditModal();
      if (!labels.length) return closeTypeCpEditModal();
      try {
        await api(`/master/task-types/${_typeCpEditId}/checkpoints`, { method: 'PUT', body: { labels } });
        showToast('Checkpoints saved on this task type', 'success');
        closeTypeCpEditModal();
      } catch (err) {
        if (msg) { msg.textContent = err.message || 'Could not save'; msg.hidden = false; }
      }
    });

    // ─── All Delegated Tasks ──────────────────────────────────────────────────────
    /** Site a delegated task belongs to: the task's project, or that project's
     *  parent site when the task points at a child (sub-project) row. */
    function taskSiteName(task) {
      const projects = state.master?.projects || [];
      const projectId = String(task?.project?.id || '');
      const row = projects.find((p) => String(p.id) === projectId) || null;
      if (row?.parent_site_id) {
        const parent = projects.find((p) => String(p.id) === String(row.parent_site_id));
        if (parent?.name) return parent.name;
      }
      return row?.name || task?.project?.name || '';
    }

    function buildAllTasksQuery() {
      const params = new URLSearchParams();
      if (els.filterDepartment.value) params.set('department_id', els.filterDepartment.value);
      if (els.filterEmployee.value) params.set('employee_id', els.filterEmployee.value);
      const st = els.filterStatus.value;
      if (st && st !== 'open') params.set('status', st);
      return params.toString();
    }

    async function loadAllTasks({ quiet = false } = {}) {
      const tbody = els.allTasksList;
      if (!quiet) {
        tbody.innerHTML = `<tr><td colspan="12" class="empty-state">Loading tasks…</td></tr>`;
        els.allTasksCards.innerHTML = `<div class="empty-state">Loading tasks…</div>`;
      }
      try {
        const query = buildAllTasksQuery();
        let tasks = await api(`/tasks/all${query ? `?${query}` : ''}`);

        if (els.filterStatus.value === 'open') {
          tasks = tasks.filter((t) => t.status === 'Pending' || t.status === 'In Progress');
        }

        const siteFilter = (els.filterSite?.value || '').trim();
        if (siteFilter) {
          const wanted = siteFilter.toLowerCase();
          tasks = tasks.filter((t) => String(taskSiteName(t) || '').trim().toLowerCase() === wanted);
        }

        const from = els.filterCreatedFrom.value ? new Date(els.filterCreatedFrom.value) : null;
        const to = els.filterCreatedTo.value ? new Date(els.filterCreatedTo.value + 'T23:59:59') : null;
        if (from || to) {
          const before = tasks.length;
          // The range matches a task when ANY of the three date columns falls
          // inside it: Assigned at, Due (plan in force), or Completed on.
          tasks = tasks.filter((t) => {
            const dates = [taskAssignedAt(t), activePlanDate(t), taskCompletedOn(t)]
              .filter(Boolean)
              .map((value) => new Date(value))
              .filter((d) => !Number.isNaN(d.getTime()));
            return dates.some((d) => (!from || d >= from) && (!to || d <= to));
          });
          const hidden = before - tasks.length;
          els.dateRangeCount.textContent = `${tasks.length} task${tasks.length !== 1 ? 's' : ''} in range${hidden ? ` · ${hidden} hidden` : ''}`;
          els.dateRangeCount.hidden = false;
        } else {
          els.dateRangeCount.hidden = true;
        }

        renderAllTasksTable(tbody, tasks);
        renderTaskList(els.allTasksCards, tasks, { showAssignee: true, allowActions: true });
      } catch (err) { showToast(err.message, 'error'); }
    }

    [els.filterDepartment, els.filterSite, els.filterEmployee, els.filterStatus]
      .filter(Boolean)
      .forEach((sel) => sel.addEventListener('change', loadAllTasks));
    [els.filterCreatedFrom, els.filterCreatedTo].forEach((inp) =>
      inp.addEventListener('change', loadAllTasks)
    );
    els.clearAllFilters?.addEventListener('click', () => {
      els.filterDepartment.value = ''; els.filterEmployee.value = '';
      if (els.filterSite) els.filterSite.value = '';
      els.filterStatus.value = 'open'; els.filterCreatedFrom.value = '';
      els.filterCreatedTo.value = ''; els.dateRangeCount.hidden = true;
      loadAllTasks();
    });

    // renders the admin "All delegated tasks" as a table (desktop)
    function assignedHoursLabel(task) {
      const orig = task.original_hours_to_complete != null && task.original_hours_to_complete !== ''
        ? Number(task.original_hours_to_complete)
        : null;
      const cur = task.hours_to_complete != null && task.hours_to_complete !== ''
        ? Number(task.hours_to_complete)
        : null;
      const display = orig != null && !Number.isNaN(orig) ? orig : cur;
      if (display == null || Number.isNaN(display)) return '—';
      return `${display}h`;
    }

    /** When the task was assigned (admin "Assigned at" column). */
    function taskAssignedAt(task) {
      return task?.assigned_at || task?.created_at || null;
    }

    /**
     * When the task actually finished: the verification stamp when verified,
     * else the employee's submission when the status is already Completed.
     * Matches the completion date used by the FMS report (verified_at /
     * verified event), with the submission fallback for unverified finishes.
     */
    function taskCompletedOn(task) {
      const status = String(task?.status || '');
      const verification = String(task?.verification_status || '');
      if (task?.verified_at) return task.verified_at;
      const verifiedEvent = taskEventsOf(task)
        .filter((event) => event?.action === 'verified' && event.at)
        .sort((a, b) => new Date(b.at) - new Date(a.at))[0];
      if (verifiedEvent?.at) return verifiedEvent.at;
      if (status === 'Completed' || verification === 'Verified') {
        return task?.sent_for_verification_at || null;
      }
      return null;
    }

    /** Date-only cell for a raw timestamp column (Assigned at / Completed on). */
    function timestampDateCellHtml(value) {
      if (!value) return '—';
      return escapeHtml(fmtDateOnly(value));
    }

    /**
     * Admin plan cell. Shows the date in force now; when a reschedule moved it,
     * the original plan stays underneath so history is never hidden.
     */
    function plannedDateCellHtml(task) {
      const current = activePlanDate(task);
      if (!current) return '—';
      const currentLabel = fmtDateOnly(current);
      const original = originalPlanDate(task);
      const moved = wasRescheduledTask(task)
        && original
        && fmtDateOnly(original) !== currentLabel;
      if (!moved) return escapeHtml(currentLabel);
      return `
        <div>${escapeHtml(currentLabel)}</div>
        <div style="font-size:0.75rem;color:#888">was ${escapeHtml(fmtDateOnly(original))}</div>
        ${needsReaccept(task) ? `<div style="font-size:0.72rem;color:#c47f00;font-weight:600">awaiting re-accept</div>` : ''}
      `;
    }

    function renderAllTasksTable(tbody, tasks) {
      if (!tasks || tasks.length === 0) {
        tbody.innerHTML = `<tr><td colspan="12" class="empty-state">${tfIcon('inbox')}No tasks found</td></tr>`;
        return;
      }
      tbody.innerHTML = '';
      tasks.forEach((task, index) => {
        const tr = document.createElement('tr');
        const statusClass = task.status.replace(/\s/g, '');

        // Sr No
        const tdSr = document.createElement('td');
        tdSr.innerHTML = `<span class="sr-number">${index + 1}</span>`;

        // Task details
        const tdDetails = document.createElement('td');
        tdDetails.className = 'task-name-cell';
        tdDetails.innerHTML = buildTaskDetailsHtml(task, { showAssignee: true });

        // Assigned at — when the admin delegated the task
        const tdAssignedAt = document.createElement('td');
        tdAssignedAt.style.wordBreak = 'break-word';
        tdAssignedAt.innerHTML = timestampDateCellHtml(taskAssignedAt(task));

        // Planned date — current plan, with the original kept visible after a move
        const tdDate = document.createElement('td');
        tdDate.style.wordBreak = 'break-word';
        tdDate.innerHTML = plannedDateCellHtml(task);

        // Completed on — verification stamp, or submission for unverified finishes
        const tdCompletedOn = document.createElement('td');
        tdCompletedOn.style.wordBreak = 'break-word';
        tdCompletedOn.innerHTML = timestampDateCellHtml(taskCompletedOn(task));

        // Hrs to complete (original assigned when available)
        const tdHrs = document.createElement('td');
        tdHrs.style.textAlign = 'center';
        tdHrs.style.fontWeight = '600';
        tdHrs.textContent = assignedHoursLabel(task);

        // Assigned to
        const tdAssigned = document.createElement('td');
        tdAssigned.innerHTML = `<strong style="font-weight:600">${escapeHtml(task.assigned_to_user?.full_name ?? '—')}</strong>`;

        // Voice note
        const tdVoice = document.createElement('td');
        tdVoice.style.textAlign = 'center';
        if (task.voice_note_url) {
          const a = document.createElement('a');
          a.href = task.voice_note_url; a.target = '_blank'; a.rel = 'noopener';
          a.className = 'media-link'; a.title = 'Play voice note'; a.innerHTML = tfIcon('mic');
          tdVoice.appendChild(a);
        } else {
          tdVoice.innerHTML = `<span class="media-none">—</span>`;
        }

        // Attachment
        const tdAttach = document.createElement('td');
        tdAttach.style.textAlign = 'center';
        if (task.attachment_url) {
          const a = document.createElement('a');
          a.href = task.attachment_url; a.target = '_blank'; a.rel = 'noopener';
          a.className = 'media-link'; a.title = 'View attachment'; a.innerHTML = tfIcon('clip');
          tdAttach.appendChild(a);
        } else {
          tdAttach.innerHTML = `<span class="media-none">—</span>`;
        }

        // Priority
        const tdPriority = document.createElement('td');
        tdPriority.innerHTML = `<span class="pill pill-${task.priority}">${task.priority}</span>`;

        // Status (with verification badge if applicable)
        const tdStatus = document.createElement('td');
        let statusHtml = `<span class="pill pill-${statusClass}">${task.status}</span>`;
        if (isTaskOnHold(task)) {
          const leaveHold = activeLeaveTaskHold(task);
          statusHtml += `<br><span class="pill pill-Pending" style="margin-top:4px">${tfIcon('pause')} ${leaveHold ? 'Leave hold' : 'On hold'}</span>`;
        } else if (task.verification_status === 'Pending Verification') {
          statusHtml += verifyingStatusPillHtml(task);
        } else if (task.verification_status === 'Verified') {
          statusHtml += verifiedStatusPillHtml(task);
        } else if (task.verification_status === 'Verification Rejected') {
          statusHtml += `<br><span class="pill pill-Rejected" style="margin-top:4px">Correction</span>`;
        } else if (hasPendingUpdation(task)) {
          statusHtml += `<br><span class="pill pill-Pending" style="margin-top:4px">${tfIcon('pencil')} Updation</span>`;
        }
        tdStatus.className = 'th-center';
        tdStatus.innerHTML = statusHtml;

        // Actions
        const tdActions = document.createElement('td');
        tdActions.className = 'row-actions';
        buildPrimaryStatusButtons(task, { showAssignee: true, allowActions: true }).forEach((btn) => tdActions.appendChild(btn));
        tdActions.appendChild(buildCardMenuElement(task, { showAssignee: true }));

        tr.append(tdSr, tdDetails, tdAssignedAt, tdDate, tdCompletedOn, tdHrs, tdAssigned, tdVoice, tdAttach, tdPriority, tdStatus, tdActions);
        tbody.appendChild(tr);
      });
    }

    // ─── Overdue Tasks (admin) ───────────────────────────────────────────────────
    // Reuses the same /tasks/all data as "All delegated tasks". Unfinished
    // tasks stay visible for recorded employee/verifier delays, with each
    // phase's clock stopped at its handoff.
    //   - if an admin has set an overdue_extended_until that's still in the
    //     future, the task moves to the "Pending" tab inside the drawer (it's
    //     still overdue against the real target_date, but someone already
    //     acknowledged it and gave the employee more time). Once that extended
    //     time itself passes, it falls back into "Today" — needs attention again.
    let overdueTasksCache = [];
    let overdueDrawerTab = 'today';

    const EMPLOYEE_PHASE_RESTART_ACTIONS = [
      'correction',
      'updation',
      'verification_rejected',
      'resume',
      'start_task',
      'reaccept_task',
      'reschedule_approved',
    ];
    const VERIFIER_PHASE_END_ACTIONS = [
      'verified',
      'verification_rejected',
      'correction',
      'updation',
      'forward_verification',
    ];

    function employeeDueAtSubmission(task, submittedAt) {
      const historicalDue = deadlineFromTaskHistory(task, submittedAt);
      if (historicalDue) return historicalDue;

      const end = parseLocalDate(submittedAt);
      const acceptedAt = parseLocalDate(task.accepted_at || task.first_accepted_at);
      const hours = assignedHoursOf(task);
      if (!end || !acceptedAt || acceptedAt > end || hours == null || hours < 0) return null;
      return addWorkingHours(acceptedAt, hours, { fromNowIfToday: false });
    }

    function employeeOverdueWorkHoursAt(task, endAt, dueAtOverride) {
      const due = dueAtOverride === undefined ? employeeDueDate(task) : dueAtOverride;
      const end = parseLocalDate(endAt);
      if (!due || !end || Number.isNaN(end.getTime())) return 0;

      const events = taskEventsOf(task);
      const endMs = end.getTime();
      const lastSubmissionAt = events
        .filter((event) => (
          event?.action === 'send_for_verification'
          && event.at
          && new Date(event.at).getTime() < endMs
        ))
        .sort((a, b) => new Date(b.at) - new Date(a.at))[0]?.at || null;
      const lastSubmissionMs = lastSubmissionAt ? new Date(lastSubmissionAt).getTime() : -Infinity;
      const latestRestart = events
        .filter((event) => (
          EMPLOYEE_PHASE_RESTART_ACTIONS.includes(event?.action)
          && event.at
          && new Date(event.at).getTime() > lastSubmissionMs
          && new Date(event.at).getTime() < endMs
        ))
        .sort((a, b) => new Date(b.at) - new Date(a.at))[0];
      const phaseStartedAt = latestRestart?.at
        || (!lastSubmissionAt
          ? [
            task.resumed_at,
            task.accepted_at,
            task.first_accepted_at,
            task.assigned_at,
            task.created_at,
          ]
            .filter((value) => value && new Date(value).getTime() < endMs)
            .sort((a, b) => new Date(b) - new Date(a))[0]
          : null);
      const phaseStart = phaseStartedAt ? parseLocalDate(phaseStartedAt) : due;
      const latestResume = events
        .filter((event) => event?.action === 'resume' && event?.at)
        .sort((a, b) => new Date(b.at) - new Date(a.at))[0];
      const latestHold = events
        .filter((event) => event?.action === 'hold' && event?.at)
        .sort((a, b) => new Date(b.at) - new Date(a.at))[0];
      const latestReschedule = events
        .filter((event) => ['reschedule_approved', 'rescheduled_by_admin'].includes(event?.action) && event?.at)
        .sort((a, b) => new Date(b.at) - new Date(a.at))[0];
      const overdueAtHold = Number(latestHold?.overdue_hours_at_hold);
      if (
        latestResume
        && latestHold
        && Number.isFinite(overdueAtHold)
        && overdueAtHold > 0
        && new Date(latestResume.at) <= end
        && new Date(latestResume.at) > new Date(latestHold.at)
        && (!latestReschedule || new Date(latestResume.at) > new Date(latestReschedule.at))
      ) {
        return overdueAtHold + elapsedWorkingHoursBetween(latestResume.at, end);
      }
      const overdueStart = phaseStart > due ? phaseStart : due;
      if (end <= overdueStart) return 0;
      return elapsedWorkingHoursBetween(overdueStart, end);
    }

    function taskOverdueDurations(task, now = new Date()) {
      const events = taskEventsOf(task);
      const submissions = events.filter(
        (event) => event?.action === 'send_for_verification' && event.at,
      );
      let employeeHours = (hasActiveVerifierGrant(task, now) ? [] : submissions).reduce((total, event) => {
        const recorded = event.employee_overdue_work_hours;
        const recordedHours = recorded != null && Number.isFinite(Number(recorded))
          ? Math.max(0, Number(recorded))
          : 0;
        const historicalDue = employeeDueAtSubmission(task, event.at);
        const reconstructedHours = employeeOverdueWorkHoursAt(
          task,
          event.at,
          historicalDue,
        );
        return total + Math.max(recordedHours, reconstructedHours);
      }, 0);

      if (
        !isClosedOrRejectedTask(task)
        && task.verification_status !== 'Pending Verification'
        && (task.status === 'In Progress' || task.status === 'Ticket Raised' || task.is_on_hold)
      ) {
        const employeeEnd = task.is_on_hold && task.held_at
          ? parseLocalDate(task.held_at)
          : now;
        employeeHours += employeeOverdueWorkHoursAt(task, employeeEnd);
      }

      const hasVerifierOverdueSnapshot = (event) => (
        event?.verifier_overdue_work_hours !== null
        && event?.verifier_overdue_work_hours !== undefined
        && String(event.verifier_overdue_work_hours).trim() !== ''
        && Number.isFinite(Number(event.verifier_overdue_work_hours))
      );
      const verifierEndEvents = events
        .filter((event) => VERIFIER_PHASE_END_ACTIONS.includes(event?.action) && event.at)
        .sort((a, b) => new Date(a.at) - new Date(b.at));
      const latestVerifierEnd = verifierEndEvents[verifierEndEvents.length - 1];
      let verifierHours = 0;
      let verificationStart = null;
      let latestVerifierEndReconstructed = false;
      let latestVerifierEndHours = 0;
      [...events]
        .filter((event) => event?.at)
        .sort((a, b) => new Date(a.at) - new Date(b.at))
        .forEach((event) => {
          if (event.action === 'send_for_verification') {
            verificationStart = null;
            return;
          }
          if (event.action === 'start_verification') {
            verificationStart = event;
            return;
          }
          if (!VERIFIER_PHASE_END_ACTIONS.includes(event.action)) return;

          const recordedHours = hasVerifierOverdueSnapshot(event)
            ? Math.max(0, Number(event.verifier_overdue_work_hours))
            : 0;
          let reconstructedHours = 0;
          if (verificationStart) {
            const startedAt = parseLocalDate(verificationStart.at);
            const endedAt = parseLocalDate(event.at);
            const allowedHours = Number(verificationStart.allowed_hours);
            if (
              startedAt
              && endedAt
              && Number.isFinite(allowedHours)
              && allowedHours > 0
              && !Number.isNaN(startedAt.getTime())
              && !Number.isNaN(endedAt.getTime())
            ) {
              const dueAt = addWorkingHours(startedAt, allowedHours, { fromNowIfToday: false });
              if (endedAt > dueAt) {
                reconstructedHours = Math.max(
                  0,
                  Math.round(elapsedWorkingHoursBetween(dueAt, endedAt) * 10) / 10,
                );
              }
            }
            if (event === latestVerifierEnd) latestVerifierEndReconstructed = true;
          }
          const phaseHours = Math.max(recordedHours, reconstructedHours);
          verifierHours += phaseHours;
          if (event === latestVerifierEnd) latestVerifierEndHours = phaseHours;
          verificationStart = null;
        });
      if (
        latestVerifierEnd
        && !latestVerifierEndReconstructed
        && task.verification_started_at
      ) {
        const reconstructedHours = verificationOverdueWorkingHours(
          task,
          task.verification_decided_at || latestVerifierEnd.at
        );
        verifierHours += Math.max(0, reconstructedHours - latestVerifierEndHours);
      }
      if (isVerificationOverdueTask(task, now)) {
        verifierHours += verificationOverdueWorkingHours(task, now);
      }

      return { employeeHours, verifierHours };
    }

    function formatOverdueDuration(hours) {
      const totalSeconds = Math.max(0, Math.floor(Number(hours || 0) * 3600));
      const seconds = totalSeconds % 60;
      const totalMinutes = Math.floor(totalSeconds / 60);
      const minutes = totalMinutes % 60;
      return `${Math.floor(totalMinutes / 60)}h ${minutes}m ${seconds}s`;
    }

    function isOverdueExtensionActive(task) {
      return !!task.overdue_extended_until && new Date(task.overdue_extended_until) > new Date();
    }

    function overdueAssigneeId(task) {
      return task.assigned_to || task.assigned_to_user?.id || '';
    }

    async function loadOverdueTasks({ quiet = false } = {}) {
      if (!quiet) {
        els.overdueTasksList.innerHTML = `<tr><td colspan="9" class="empty-state">Loading overdue tasks…</td></tr>`;
        els.overdueTasksCards.innerHTML = `<div class="empty-state">Loading overdue tasks…</div>`;
      }
      try {
        syncOverdueEmployeeDropdown();
        const empId = els.overdueFilterEmployee?.value || '';
        const tasks = await api('/tasks/all');
        const now = new Date();
        const overdue = tasks.filter((t) => {
          if (isClosedOrRejectedTask(t)) return false;
          const delays = taskOverdueDurations(t, now);
          if (
            !isDelegatedOverdueTask(t, now)
            && delays.employeeHours <= 0
            && delays.verifierHours <= 0
          ) return false;
          if (empId && overdueAssigneeId(t) !== empId) return false;
          return true;
        }).sort((a, b) => {
          const aVerify = isVerificationOverdueTask(a, now) ? 0 : 1;
          const bVerify = isVerificationOverdueTask(b, now) ? 0 : 1;
          if (aVerify !== bVerify) return aVerify - bVerify;
          const aDue = employeeWorkDueDate(a) || parseLocalDate(a.target_date) || now;
          const bDue = employeeWorkDueDate(b) || parseLocalDate(b.target_date) || now;
          return aDue - bDue;
        });

        overdueTasksCache = overdue;
        renderOverdueTasksTable(els.overdueTasksList, overdue);
        renderTaskList(els.overdueTasksCards, overdue, {
          showAssignee: true,
          allowActions: true,
          overdueMode: true,
        });
        setBadge('overdueTaskBadge', overdue.length);

        // Recurring tasks that have missed a due date also count as "overdue"
        // for the admin — kept in their own "Recurring Task" tab since they're
        // a different kind of record (instances, not delegated tasks).
        const recurringAll = await api('/recurring-tasks/all').catch(() => []);
        const overdueRecurring = recurringAll
          .filter((t) => t.is_overdue && (!empId || overdueAssigneeId(t) === empId))
          .sort((a, b) => b.overdue_days - a.overdue_days);
        renderOverdueRecurringSection(overdueRecurring);
        setBadge('overdueRecurringBadge', overdueRecurring.length);
      } catch (err) { showToast(err.message, 'error'); }
    }

    els.overdueFilterEmployee?.addEventListener('change', () => {
      if (state.activeView === 'overdue') loadOverdueTasks();
    });
    els.clearOverdueFilters?.addEventListener('click', () => {
      if (els.overdueFilterEmployee) els.overdueFilterEmployee.value = '';
      if (state.activeView === 'overdue') loadOverdueTasks();
    });

    // ─── Overdue tab switching: Task ↔ Recurring Task ──────────────────────────
    __tfReadyFns.push(() => {
      document.querySelectorAll('#overdueTabBar .my-tasks-tab-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('#overdueTabBar .my-tasks-tab-btn').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          const tab = btn.dataset.overduetab;
          const taskPanel = document.getElementById('overdueTaskTabPanel');
          const recPanel = document.getElementById('overdueRecurringTabPanel');
          if (taskPanel) taskPanel.hidden = tab !== 'task';
          if (recPanel) recPanel.hidden = tab !== 'recurring';
        });
      });
    });

    function renderOverdueRecurringSection(tasks) {
      const tbody = document.getElementById('overdueRecurringTableBody');
      const cards = document.getElementById('overdueRecurringCards');
      if (!tbody || !cards) return;

      if (tasks.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="empty-state">${tfIcon('done')}No overdue recurring tasks</td></tr>`;
        cards.innerHTML = `<div class="empty-state">${tfIcon('done')}No overdue recurring tasks</div>`;
        return;
      }

      tbody.innerHTML = '';
      cards.innerHTML = '';
      tasks.forEach((task) => {
        const projectName = task.project?.name || '—';
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td><strong>${escapeHtml(task.assigned_to_user?.full_name ?? '—')}</strong></td>
          <td><strong style="font-weight:600">${escapeHtml(projectName)}</strong></td>
          <td>${escapeHtml(task.description ?? '')}</td>
          <td>${escapeHtml(freqLabel(task))}</td>
          <td>${escapeHtml(fmtDateOnly(task.oldest_overdue_date))}</td>
          <td><span class="pill pill-Rejected">${task.overdue_days} day${task.overdue_days > 1 ? 's' : ''}</span></td>
        `;
        tbody.appendChild(tr);

        const card = document.createElement('div');
        card.className = 'task-card';
        card.innerHTML = `
          <div class="task-card-header">
            <span class="pill pill-Rejected">${task.overdue_days} day${task.overdue_days > 1 ? 's' : ''} overdue</span>
            <span style="font-size:12px;color:#888">${escapeHtml(freqLabel(task))}</span>
          </div>
          <div class="task-card-body">
            <div class="task-detail-line"><span class="task-detail-label">Employee:</span> ${escapeHtml(task.assigned_to_user?.full_name ?? '—')}</div>
            <div class="task-detail-line"><span class="task-detail-label">Project:</span> ${escapeHtml(projectName)}</div>
            <div class="task-detail-line"><strong>${escapeHtml(task.description ?? '')}</strong></div>
            <div class="task-detail-line"><span class="task-detail-label">Overdue since:</span> ${escapeHtml(fmtDateOnly(task.oldest_overdue_date))}</div>
          </div>
        `;
        cards.appendChild(card);
      });
    }

    // renders the admin "Overdue tasks" as a table (desktop) — adds a Verifier
    // column and a Source badge, and clicking a row opens the Today/Pending
    // detail drawer for that task.
    function renderOverdueTasksTable(tbody, tasks) {
      if (!tasks || tasks.length === 0) {
        tbody.innerHTML = `<tr><td colspan="9" class="empty-state">${tfIcon('done')}No overdue tasks</td></tr>`;
        return;
      }
      tbody.innerHTML = '';
      tasks.forEach((task, index) => {
        const tr = document.createElement('tr');
        tr.style.cursor = 'pointer';
        const statusClass = task.status.replace(/\s/g, '');
        const delays = taskOverdueDurations(task);

        // Sr No
        const tdSr = document.createElement('td');
        tdSr.innerHTML = `<span class="sr-number">${index + 1}</span>`;

        // Task details
        const tdDetails = document.createElement('td');
        tdDetails.className = 'task-name-cell';
        tdDetails.innerHTML = buildTaskDetailsHtml(task, { showAssignee: true });

        // Source — why is this overdue: stuck before submission, or stuck in verification?
        const tdSource = document.createElement('td');
        const sourceBadges = [];
        if (delays.employeeHours > 0 || isAssignmentOverdueTask(task)) {
          sourceBadges.push(`<span class="source-badge source-assignment">${tfIcon('clipboard')} Employee</span>`);
        }
        if (delays.verifierHours > 0 || isVerificationOverdueTask(task)) {
          sourceBadges.push(`<span class="source-badge source-verification">${tfIcon('hourglass')} Verifier</span>`);
        }
        tdSource.innerHTML = sourceBadges.join('<br>');

        // Overdue detail (assignment work hours or verification SLA — verifier's chosen hours)
        const tdDate = document.createElement('td');
        tdDate.style.wordBreak = 'break-word';
        tdDate.innerHTML = fmtOverdueDateCell(task);
        if (isOverdueExtensionActive(task)) {
          tdDate.innerHTML += `<div style="color:var(--emerald);font-size:0.75rem;margin-top:2px">${tfIcon('clock')} Extended to ${fmtDate(task.overdue_extended_until)}</div>`;
        }

        // Assigned to
        const tdAssigned = document.createElement('td');
        tdAssigned.innerHTML = `<strong style="font-weight:600">${escapeHtml(task.assigned_to_user?.full_name ?? '—')}</strong>`;

        // Verifier — who must verify (highlight when verification overdue)
        const tdVerifier = document.createElement('td');
        if (task.verifier?.full_name) {
          const allowedHours = verificationAllowedHoursOf(task);
          const verifyNote = isVerificationOverdueTask(task)
            ? `<div style="color:#d33;font-size:0.75rem;margin-top:2px">Pending verify${allowedHours ? ` &gt;${escapeHtml(String(allowedHours))}h` : ' overdue'}</div>`
            : (task.verification_status === 'Pending Verification' && !task.verification_started_at
              ? `<div style="color:var(--muted);font-size:0.75rem;margin-top:2px">Not started yet</div>`
              : '');
          tdVerifier.innerHTML = `<strong style="font-weight:600">${escapeHtml(task.verifier.full_name)}</strong>${verifyNote}`;
        } else {
          tdVerifier.innerHTML = `<span class="media-none">—</span>`;
        }

        // Priority
        const tdPriority = document.createElement('td');
        tdPriority.innerHTML = `<span class="pill pill-${task.priority}">${task.priority}</span>`;

        // Status (with verification badge if applicable)
        const tdStatus = document.createElement('td');
        let statusHtml = `<span class="pill pill-${statusClass}">${task.status}</span>`;
        if (isTaskOnHold(task)) {
          const leaveHold = activeLeaveTaskHold(task);
          statusHtml += `<br><span class="pill pill-Pending" style="margin-top:4px">${tfIcon('pause')} ${leaveHold ? 'Leave hold' : 'On hold'}</span>`;
        } else if (task.verification_status === 'Pending Verification') {
          statusHtml += verifyingStatusPillHtml(task);
        } else if (task.verification_status === 'Verification Rejected') {
          statusHtml += `<br><span class="pill pill-Rejected" style="margin-top:4px">Correction</span>`;
        } else if (hasPendingUpdation(task)) {
          statusHtml += `<br><span class="pill pill-Pending" style="margin-top:4px">${tfIcon('pencil')} Updation</span>`;
        }
        tdStatus.className = 'th-center';
        tdStatus.innerHTML = statusHtml;

        // Actions — overdue view only offers "Mark as done" + "Set extended time"
        const tdActions = document.createElement('td');
        tdActions.className = 'row-actions';
        tdActions.addEventListener('click', (e) => e.stopPropagation()); // don't open drawer when using the menu
        tdActions.appendChild(buildOverdueMenuElement(task));

        tr.append(tdSr, tdDetails, tdSource, tdDate, tdAssigned, tdVerifier, tdPriority, tdStatus, tdActions);
        tr.addEventListener('click', () => openOverdueDrawer(task.id));
        tbody.appendChild(tr);
      });
    }

    // Dedicated 3-dot menu for the Overdue view — intentionally just these two
    // actions (not the full reschedule/reassign/reject menu used elsewhere),
    // since "deal with it from here" in this view means either finish it or
    // buy it more time.
    function buildOverdueMenuElement(task) {
      const wrap = document.createElement('div'); wrap.className = 'card-menu';
      const menuBtn = document.createElement('button');
      menuBtn.type = 'button'; menuBtn.className = 'card-menu-btn';
      menuBtn.setAttribute('aria-label', 'More options'); menuBtn.textContent = '⋮';
      const menuList = document.createElement('div');
      menuList.className = 'card-menu-list'; menuList.hidden = true;

      const items = [];
      if (task.status !== 'Completed') {
        items.push({ label: '✅ Mark as done', onClick: () => updateStatus(task.id, 'Completed') });
      }
      items.push({ label: '⏱ Set extended time', onClick: () => openOverdueExtendModal(task) });

      items.forEach((item) => {
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'card-menu-item'; btn.textContent = item.label;
        btn.addEventListener('click', () => { menuList.hidden = true; item.onClick(); });
        menuList.appendChild(btn);
      });

      menuBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        document.querySelectorAll('.card-menu-list').forEach((l) => { if (l !== menuList) l.hidden = true; });
        const willShow = menuList.hidden;
        menuList.hidden = !menuList.hidden;
        if (willShow) positionCardMenu(menuBtn, menuList);
      });
      wrap.appendChild(menuBtn); wrap.appendChild(menuList);
      return wrap;
    }

    // ─── Set extended time modal ──────────────────────────────────────────────
    function openOverdueExtendModal(task) {
      state.pendingTaskId = task.id;
      els.overdueExtendFormMsg.hidden = true;
      els.overdueExtendDate.value = task.overdue_extended_until ? toDatetimeLocalValue(task.overdue_extended_until) : '';
      els.overdueExtendReason.value = task.overdue_extension_reason ?? '';
      els.overdueExtendModal.hidden = false;
    }
    els.closeOverdueExtendModal?.addEventListener('click', () => { els.overdueExtendModal.hidden = true; });
    els.cancelOverdueExtendModal?.addEventListener('click', () => { els.overdueExtendModal.hidden = true; });
    els.overdueExtendForm?.addEventListener('submit', async (e) => {
      e.preventDefault(); els.overdueExtendFormMsg.hidden = true;
      try {
        await api(`/tasks/${state.pendingTaskId}/overdue-extend`, {
          method: 'PATCH',
          body: { extended_until: els.overdueExtendDate.value, reason: els.overdueExtendReason.value }
        });
        showToast('Extended time saved ⏱', 'success');
        els.overdueExtendModal.hidden = true;
        if (state.activeView === 'overdue') loadOverdueTasks({ quiet: true });
      } catch (err) { els.overdueExtendFormMsg.textContent = err.message; els.overdueExtendFormMsg.hidden = false; }
    });

    // ─── Overdue detail drawer (Today / Pending tabs) ─────────────────────────
    // "Today" = needs attention right now (no active extension, or the
    // extension itself has already lapsed). "Pending" = an admin already gave
    // the employee more time and that window hasn't passed yet.
    function openOverdueDrawer(taskId) {
      const task = overdueTasksCache.find((t) => t.id === taskId);
      if (!task) return;
      overdueDrawerTab = isOverdueExtensionActive(task) ? 'pending' : 'today';
      renderOverdueDrawer();
      els.overdueDrawerBackdrop.hidden = false;
    }
    els.closeOverdueDrawer?.addEventListener('click', () => { els.overdueDrawerBackdrop.hidden = true; });
    els.overdueDrawerBackdrop?.addEventListener('click', (e) => {
      if (e.target === els.overdueDrawerBackdrop) els.overdueDrawerBackdrop.hidden = true;
    });
    els.overdueTabToday?.addEventListener('click', () => { overdueDrawerTab = 'today'; renderOverdueDrawer(); });
    els.overdueTabPending?.addEventListener('click', () => { overdueDrawerTab = 'pending'; renderOverdueDrawer(); });

    function renderOverdueDrawer() {
      const today = overdueTasksCache.filter((t) => !isOverdueExtensionActive(t));
      const pending = overdueTasksCache.filter((t) => isOverdueExtensionActive(t));

      els.overdueTabTodayCount.textContent = today.length;
      els.overdueTabPendingCount.textContent = pending.length;
      els.overdueTabToday.classList.toggle('active', overdueDrawerTab === 'today');
      els.overdueTabPending.classList.toggle('active', overdueDrawerTab === 'pending');

      const list = overdueDrawerTab === 'today' ? today : pending;
      const body = els.overdueDrawerBody;

      if (!list.length) {
        body.innerHTML = `<div class="empty-state">${overdueDrawerTab === 'today' ? 'Nothing needs attention right now 🎉' : 'No tasks on extended time'}</div>`;
        return;
      }

      body.innerHTML = '';
      list.forEach((task) => {
        const source = taskOverdueSource(task);
        const item = document.createElement('div');
        item.className = 'drawer-task-item';
        item.innerHTML = `
          ${source === 'verification'
            ? `<span class="source-badge source-verification">${tfIcon('hourglass')} Verification</span>`
            : `<span class="source-badge source-assignment">${tfIcon('clipboard')} Assignment</span>`}
          <div class="task-detail-line"><strong>${escapeHtml(task.description ?? '')}</strong></div>
          <div class="task-detail-line"><span class="task-detail-label">Assigned to:</span> ${escapeHtml(task.assigned_to_user?.full_name ?? '—')}</div>
          ${task.verifier?.full_name ? `<div class="task-detail-line"><span class="task-detail-label">Verifier:</span> ${escapeHtml(task.verifier.full_name)}</div>` : ''}
          <div class="task-detail-line"><span class="task-detail-label">Planned date:</span> ${escapeHtml(fmtDateOnly(task.target_date))}</div>
          ${overdueDrawerTab === 'pending' ? `
            <div class="drawer-extension-note">
              ${tfIcon('clock')} Extended to <strong>${escapeHtml(fmtDate(task.overdue_extended_until))}</strong>
              ${task.overdue_extension_reason ? `<br>Reason: ${escapeHtml(task.overdue_extension_reason)}` : ''}
            </div>
          ` : ''}
          <div class="drawer-task-actions"></div>
        `;
        const actionsEl = item.querySelector('.drawer-task-actions');
        if (task.status !== 'Completed') {
          actionsEl.appendChild(makeActionBtn('action-complete', '✅ Mark as done', () => updateStatus(task.id, 'Completed')));
        }
        actionsEl.appendChild(makeActionBtn('action-start', '⏱ Set extended time', () => openOverdueExtendModal(task)));
        body.appendChild(item);
      });
    }

    // ─── My Tasks (day-wise Mon…Sun + Open/Done) ───────────────────────────────
    function istYmdLocal(d = new Date()) {
      return new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    }
    function weekMondayLocal(ymd) {
      const [Y, M, D] = ymd.split('-').map(Number);
      const d = new Date(Y, M - 1, D);
      const wd = d.getDay();
      const diff = wd === 0 ? -6 : 1 - wd;
      d.setDate(d.getDate() + diff);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    function addDaysLocal(ymd, n) {
      const [Y, M, D] = ymd.split('-').map(Number);
      const d = new Date(Y, M - 1, D);
      d.setDate(d.getDate() + n);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    function taskDueYmdLocal(task) {
      const raw = task?.target_date;
      if (!raw) return null;
      const s = String(raw);
      if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
      try { return istYmdLocal(new Date(s)); } catch { return null; }
    }

    function setTaskFilterOptions(id, values, placeholder) {
      const select = document.getElementById(id);
      if (!select) return;
      const previous = select.value;
      const unique = [...new Map(values.filter((item) => item.value).map((item) => [item.value, item])).values()]
        .sort((a, b) => a.label.localeCompare(b.label));
      select.innerHTML = '';
      const allOption = document.createElement('option');
      allOption.value = '';
      allOption.textContent = placeholder;
      select.appendChild(allOption);
      unique.forEach(({ value, label }) => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        select.appendChild(option);
      });
      if (unique.some((item) => item.value === previous)) select.value = previous;
    }

    function populateTaskListFilterOptions(prefix, rows, getStatus) {
      const projects = rows.map((row) => row.project).filter((item) => item?.id && item?.name)
        .map((item) => ({ value: String(item.id), label: item.name }));
      const types = rows.map((row) => row.task_type).filter((item) => item?.id && item?.name)
        .map((item) => ({ value: String(item.id), label: item.name }));
      const statuses = rows.map((row) => getStatus(row)).filter(Boolean)
        .map((status) => ({ value: status, label: status }));
      setTaskFilterOptions(`${prefix}-project`, projects, 'All projects');
      setTaskFilterOptions(`${prefix}-type`, types, 'All types');
      setTaskFilterOptions(`${prefix}-status`, statuses, 'All statuses');
    }

    function applyTaskListFilters(rows, prefix, { getStatus, getDate, searchFields = [] }) {
      const value = (name) => document.getElementById(`${prefix}-${name}`)?.value || '';
      const query = value('q').trim().toLowerCase();
      const project = value('project');
      const type = value('type');
      const status = value('status');
      const from = value('from');
      const to = value('to');
      const filtered = rows.filter((row) => {
        if (query && !searchFields(row).some((field) => String(field || '').toLowerCase().includes(query))) return false;
        if (project && String(row.project?.id || '') !== project) return false;
        if (type && String(row.task_type?.id || '') !== type) return false;
        if (status && getStatus(row) !== status) return false;
        const date = getDate(row);
        if (from && (!date || date < from)) return false;
        if (to && (!date || date > to)) return false;
        return true;
      });
      const isFiltered = query || project || type || status || from || to;
      const countId = `${prefix.replace(/-filter$/, '').replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())}FilterCount`;
      const count = document.getElementById(countId);
      if (count) {
        count.hidden = !isFiltered;
        count.textContent = isFiltered ? `Showing ${filtered.length} of ${rows.length} tasks` : '';
      }
      return filtered;
    }

    function isDeliverableRecurringTask(task) {
      return String(task?.task_type?.name || '').trim().toLowerCase() === 'deliverable';
    }

    function recurringTimerInfo(task, now = new Date()) {
      const instance = task?.instance;
      if (!isDeliverableRecurringTask(task) || !instance?.started_at || !instance?.work_due_at) return null;
      const dueAt = new Date(instance.work_due_at);
      if (Number.isNaN(dueAt.getTime())) return null;
      const completedAt = instance.status === 'Completed' && instance.completed_at
        ? new Date(instance.completed_at)
        : null;
      const isCompleted = completedAt && !Number.isNaN(completedAt.getTime());
      const remainingMs = dueAt.getTime() - (isCompleted ? completedAt.getTime() : now.getTime());
      const totalMinutes = Math.ceil(Math.abs(remainingMs) / 60000);
      const hours = Math.floor(totalMinutes / 60);
      const minutes = totalMinutes % 60;
      const duration = hours ? `${hours}h ${minutes}m` : `${minutes}m`;
      const overdue = isCompleted ? remainingMs < 0 : remainingMs <= 0;
      return {
        dueAt: instance.work_due_at,
        overdue,
        completed: !!isCompleted,
        label: isCompleted
          ? overdue ? `Overdue by ${duration} at completion` : `Completed with ${duration} left`
          : remainingMs > 0 ? `${duration} left` : `Overdue by ${duration}`,
      };
    }

    function recurringTimerMarkup(task) {
      const timer = recurringTimerInfo(task);
      if (!timer) return '';
      const timerAttribute = timer.completed ? '' : ` data-recurring-timer-due="${escapeHtml(timer.dueAt)}"`;
      return `<div class="recurring-instance-timer${timer.overdue ? ' overdue' : ''}"${timerAttribute}>${escapeHtml(timer.label)}</div>`;
    }

    function isRecurringCompletionOverdue(task) {
      const instance = task?.instance;
      if (instance?.status !== 'Completed' || !instance.completed_at || !instance.work_due_at) return false;
      const completedAt = new Date(instance.completed_at);
      const dueAt = new Date(instance.work_due_at);
      return !Number.isNaN(completedAt.getTime()) &&
        !Number.isNaN(dueAt.getTime()) &&
        completedAt.getTime() > dueAt.getTime();
    }

    function refreshRecurringTaskTimers() {
      const now = new Date();
      document.querySelectorAll('[data-recurring-timer-due]').forEach((timerEl) => {
        const dueAt = new Date(timerEl.dataset.recurringTimerDue);
        if (Number.isNaN(dueAt.getTime())) return;
        const remainingMs = dueAt.getTime() - now.getTime();
        const totalMinutes = Math.ceil(Math.abs(remainingMs) / 60000);
        const hours = Math.floor(totalMinutes / 60);
        const minutes = totalMinutes % 60;
        const duration = hours ? `${hours}h ${minutes}m` : `${minutes}m`;
        const overdue = remainingMs <= 0;
        timerEl.textContent = overdue ? `Overdue by ${duration}` : `${duration} left`;
        timerEl.classList.toggle('overdue', overdue);
        const status = timerEl.closest('td, .task-card')?.querySelector('[data-recurring-status-due]');
        if (status) {
          status.textContent = overdue ? 'Overdue' : 'In Progress';
          status.classList.toggle('pill-Rejected', overdue);
          status.classList.toggle('pill-InProgress', !overdue);
          status.classList.remove('pill-In-Progress');
        }
      });
    }

    function isRecurringTaskOverdue(task) {
      if (task?.instance?.status === 'Completed') return isRecurringCompletionOverdue(task);
      if (task?.instance?.status === 'NotApplicable') return false;
      const timer = recurringTimerInfo(task);
      if (timer) return timer.overdue;
      if (typeof task?.is_overdue === 'boolean') return task.is_overdue;
      const dueDate = String(task?.due_date || '').slice(0, 10);
      return !!dueDate && dueDate < istYmdLocal();
    }

    function recurringInstanceFilterStatus(task) {
      const status = String(task.instance?.status || '').toLowerCase();
      if (status === 'completed') {
        return isRecurringCompletionOverdue(task) ? 'Completed (Overdue)' : 'Completed';
      }
      if (status === 'notapplicable') return 'Not Applicable';
      if (isRecurringTaskOverdue(task)) return 'Overdue';
      return 'Pending';
    }

    let officeMyDayYmd = istYmdLocal();
    let officeMyShowDone = false;
    let officeMyAllTasks = [];
    let officeMyRecurringTasks = [];

    function renderOfficeDayRow() {
      const row = document.getElementById('officeMyTasksDayRow');
      if (!row) return;
      const today = istYmdLocal();
      const mon = weekMondayLocal(today);
      const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      row.innerHTML = '';
      row.style.cssText = 'display:flex;gap:6px;overflow-x:auto;padding-bottom:4px;';
      names.forEach((label, i) => {
        const ymd = addDaysLocal(mon, i);
        const [Y, M, D] = ymd.split('-').map(Number);
        const dayNum = new Date(Y, M - 1, D).getDate();
        const openN = officeMyAllTasks.filter((t) => {
          const due = taskDueYmdLocal(t);
          if (t.status === 'Completed' || isRejectedTask(t)) return false;
          if (!due) return ymd === today;
          return due === ymd || (ymd === today && due < today);
        }).length;
        const btn = document.createElement('button');
        btn.type = 'button';
        const act = ymd === officeMyDayYmd;
        btn.style.cssText = `flex:0 0 auto;min-width:52px;padding:8px;border-radius:12px;border:1px solid ${ymd === today ? '#c96a10' : '#e8e2d8'};background:${act ? 'linear-gradient(135deg,#7a2e00,#c96a10)' : '#fff'};color:${act ? '#fff' : '#3d1200'};cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:2px;`;
        btn.innerHTML = `<span style="font-size:11px;font-weight:700">${label}</span><span style="font-size:15px;font-weight:800">${dayNum}</span><span style="font-size:9px">${openN ? openN + ' open' : '—'}</span>`;
        btn.addEventListener('click', () => {
          officeMyDayYmd = ymd;
          officeMyShowDone = false;
          document.getElementById('officeMyOpenBtn')?.classList.add('active');
          document.getElementById('officeMyDoneBtn')?.classList.remove('active');
          paintOfficeMyTasks();
          renderOfficeDayRow();
        });
        row.appendChild(btn);
      });
    }

    function filterOfficeMyByDay(tasks) {
      const today = istYmdLocal();
      const dayYmd = officeMyDayYmd;
      return (tasks || []).filter((t) => {
        const due = taskDueYmdLocal(t);
        const done = t.status === 'Completed';
        if (officeMyShowDone) {
          if (!done) return false;
          if (due === dayYmd) return true;
          if (t.completed_at && istYmdLocal(t.completed_at) === dayYmd) return true;
          return false;
        }
        if (done || isRejectedTask(t)) return false;
        if (!due) return dayYmd === today;
        if (due === dayYmd) return true;
        if (dayYmd === today && due < today) return true;
        return false;
      });
    }

    function paintOfficeMyTasks() {
      const dayRow = document.getElementById('officeMyTasksDayRow');
      if (dayRow) dayRow.hidden = true;
      const odBar = document.getElementById('myTasksOpenDoneBar');
      if (odBar) odBar.hidden = true;

      // Classic My Tasks: open work only — Completed is admin All-delegated history
      const allVisibleTasks = (Array.isArray(officeMyAllTasks) ? officeMyAllTasks : [])
        .filter((t) => t.status !== 'Completed' && !isRejectedTask(t));
      populateTaskListFilterOptions('my-tasks-filter', allVisibleTasks, (task) => task.status);
      const visibleTasks = applyTaskListFilters(allVisibleTasks, 'my-tasks-filter', {
        getStatus: (task) => task.status,
        getDate: (task) => taskDueYmdLocal(task),
        searchFields: (task) => [task.description, task.project?.name, task.task_type?.name],
      });
      myTasksTimerCache = visibleTasks;
      renderMyTasksTable(els.myTasksTableBody, visibleTasks, []);
      els.myTasksList.innerHTML = '';
      els.myTasksList.classList.add('task-list');
      visibleTasks.forEach((t) =>
        els.myTasksList.appendChild(renderTaskCard(t, {
          showAssignee: false,
          allowActions: true,
          useCreatedDueDate: true,
          myTasksActionStyle: true
        }))
      );
      if (!visibleTasks.length) {
        els.myTasksTableBody.innerHTML = `<tr><td colspan="8" class="empty-state">No tasks</td></tr>`;
        els.myTasksList.innerHTML = `<div class="empty-state">${tfIcon('inbox')}No tasks</div>`;
      }
    }

    function updateMyRecurringBadge() {
      const badge = document.getElementById('myRecurringBadge');
      if (!badge) return;
      const n = (Array.isArray(officeMyRecurringTasks) ? officeMyRecurringTasks : []).filter((t) => {
        const st = t.instance?.status;
        return st !== 'Completed' && st !== 'NotApplicable';
      }).length;
      if (n > 0) {
        badge.hidden = false;
        badge.textContent = String(n);
      } else {
        badge.hidden = true;
        badge.textContent = '0';
      }
    }

    async function paintMyRecurringInMyTasks() {
      const tbody = document.getElementById('myTasksRecurringTableBody');
      const list = document.getElementById('myTasksRecurringList');
      if (!tbody) return;

      const refresh = async () => {
        try {
          const refreshed = await api('/recurring-tasks/my');
          officeMyRecurringTasks = Array.isArray(refreshed) ? refreshed : [];
          paintMyRecurringInMyTasks();
          updateMyRecurringBadge();
          refreshNavBadges();
        } catch (err) {
          showToast(err.message, 'error');
        }
      };

      const tasks = Array.isArray(officeMyRecurringTasks) ? officeMyRecurringTasks : [];
      const allRows = tasks.filter((t) => {
        const st = t.instance?.status;
        if (st === 'Completed' || st === 'NotApplicable') return !!t.is_today;
        return true;
      });
      populateTaskListFilterOptions('my-recurring-filter', allRows, recurringInstanceFilterStatus);
      const showRows = applyTaskListFilters(allRows, 'my-recurring-filter', {
        getStatus: recurringInstanceFilterStatus,
        getDate: (task) => String(task.due_date || '').slice(0, 10),
        searchFields: (task) => [task.description, task.project?.name, task.task_type?.name, freqLabel(task)],
      });

      updateMyRecurringBadge();

      if (!showRows.length) {
        tbody.innerHTML = `<tr><td colspan="4" class="empty-state">No recurring tasks assigned to you</td></tr>`;
        if (list) list.innerHTML = `<div class="empty-state">No recurring tasks assigned to you</div>`;
        return;
      }

      renderEmployeeRecurringTable(showRows, tbody, refresh);
      if (list) {
        list.innerHTML = '';
        renderEmployeeRecurringList(showRows, list, refresh);
      }
    }

    async function loadMyTasks({ quiet = false } = {}) {
      if (!quiet) {
        els.myTasksTableBody.innerHTML = `<tr><td colspan="8" class="empty-state">Loading tasks…</td></tr>`;
        els.myTasksList.innerHTML = '<div class="empty-state">Loading tasks…</div>';
      }

      const isAdmin = state.user.role === 'admin';
      const tabBar = document.getElementById('myTasksTabBar');
      const otherBtn = document.getElementById('otherPendingTabBtn');
      const recurringBtn = document.getElementById('myRecurringTabBtn');
      const myPanel = document.getElementById('myTaskTabPanel');
      const recPanel = document.getElementById('myRecurringTabPanel');
      const otherPanel = document.getElementById('otherPendingTabPanel');

      // Recurring + Other Pending tabs are admin-only (employees use sidebar "My recurring tasks")
      if (recurringBtn) recurringBtn.hidden = !isAdmin;
      if (otherBtn) otherBtn.hidden = !isAdmin;
      if (tabBar) tabBar.hidden = !isAdmin;
      if (!isAdmin) {
        if (myPanel) myPanel.hidden = false;
        if (recPanel) recPanel.hidden = true;
        if (otherPanel) otherPanel.hidden = true;
        document.querySelectorAll('#myTasksTabBar .my-tasks-tab-btn').forEach((b) => {
          b.classList.toggle('active', b.dataset.mytab === 'mytask');
        });
      } else if (tabBar) {
        tabBar.hidden = false;
      }

      const recBody = document.getElementById('myTasksRecurringTableBody');
      if (recBody && !quiet) recBody.innerHTML = `<tr><td colspan="4" class="empty-state">Loading recurring…</td></tr>`;

      try {
        const [allTasks, recurring, verifications] = await Promise.all([
          api('/tasks/my'),
          isAdmin ? api('/recurring-tasks/my').catch(() => []) : Promise.resolve([]),
          api('/tasks/verifications').catch((err) => {
            showToast(`Could not check active verifications: ${err.message}`, 'error');
            return [];
          }),
        ]);
        officeMyAllTasks = Array.isArray(allTasks) ? allTasks : [];
        _myLeaveHoldSignature = JSON.stringify(officeMyAllTasks.map((task) => [
          String(task.id),
          leaveTaskHoldEvents(task).map((event) => [
            event.leave_id,
            event.held_at,
            event.resume_at,
          ]),
        ]));
        scheduleLeaveHoldTransitionRefresh(officeMyAllTasks);
        officeMyRecurringTasks = Array.isArray(recurring) ? recurring : [];
        myVerificationTimerCache = Array.isArray(verifications) ? verifications : [];
        paintOfficeMyTasks();
        if (isAdmin) paintMyRecurringInMyTasks();
      } catch (err) {
        showToast(err.message, 'error');
      }
    }

    __tfReadyFns.push(() => {
      // Open/Done day-list UI removed — keep stub ids harmless if referenced
    });

    // ─── "My Tasks" tabs: My Task | My Recurring Task | Other Pending (admin) ───
    __tfReadyFns.push(() => {
      const bindMyListFilters = (prefix, repaint) => {
        const apply = () => repaint();
        document.getElementById(`${prefix}-apply`)?.addEventListener('click', apply);
        document.getElementById(`${prefix}-clear`)?.addEventListener('click', () => {
          ['q', 'project', 'type', 'status', 'from', 'to'].forEach((field) => {
            const control = document.getElementById(`${prefix}-${field}`);
            if (control) control.value = '';
          });
          repaint();
        });
        ['project', 'type', 'status', 'from', 'to'].forEach((field) => {
          document.getElementById(`${prefix}-${field}`)?.addEventListener('change', apply);
        });
        let debounce;
        document.getElementById(`${prefix}-q`)?.addEventListener('input', () => {
          clearTimeout(debounce);
          debounce = setTimeout(apply, 320);
        });
      };
      bindMyListFilters('my-tasks-filter', paintOfficeMyTasks);
      bindMyListFilters('my-recurring-filter', paintMyRecurringInMyTasks);

      document.querySelectorAll('#myTasksTabBar .my-tasks-tab-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('#myTasksTabBar .my-tasks-tab-btn').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          const tab = btn.dataset.mytab;
          const myPanel = document.getElementById('myTaskTabPanel');
          const recPanel = document.getElementById('myRecurringTabPanel');
          const otherPanel = document.getElementById('otherPendingTabPanel');
          if (myPanel) myPanel.hidden = tab !== 'mytask';
          if (recPanel) recPanel.hidden = tab !== 'recurring';
          if (otherPanel) otherPanel.hidden = tab !== 'other';
          if (tab === 'recurring') paintMyRecurringInMyTasks();
          if (tab === 'other') loadOtherPendingWork();
        });
      });

      // Other Pending Work has its own 3 sub-tabs: Leave / Verification / Tickets
      document.querySelectorAll('#otherPendingSubTabBar .my-tasks-tab-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('#otherPendingSubTabBar .my-tasks-tab-btn').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          const sub = btn.dataset.subtab;
          const leaves = document.getElementById('otherPendingLeavesList');
          const verifs = document.getElementById('otherPendingVerificationsWrap');
          const ticks = document.getElementById('otherPendingTicketsList');
          if (leaves) leaves.hidden = sub !== 'leave';
          if (verifs) verifs.hidden = sub !== 'verification';
          if (ticks) ticks.hidden = sub !== 'tickets';
        });
      });
    });

    // Read-only summary of things pending elsewhere that need the admin's
    // attention — leave requests, verifications, open tickets. Nothing can be
    // actioned from here on purpose; approve/verify/resolve from the real
    // pages, and an item disappears from this list on its own the moment it's
    // no longer pending (next time this tab loads).
    async function loadOtherPendingWork() {
      const leavesWrap = document.getElementById('otherPendingLeavesList');
      const verifWrap = document.getElementById('otherPendingVerificationsList');
      const verifTableBody = document.getElementById('otherPendingVerificationsTableBody');
      const ticketsWrap = document.getElementById('otherPendingTicketsList');
      if (!leavesWrap || !verifWrap || !ticketsWrap) return;

      leavesWrap.innerHTML = '<div class="empty-state">Loading…</div>';
      verifWrap.innerHTML = '<div class="empty-state">Loading…</div>';
      if (verifTableBody) verifTableBody.innerHTML = `<tr><td colspan="9" class="empty-state">Loading…</td></tr>`;
      ticketsWrap.innerHTML = '<div class="empty-state">Loading…</div>';

      try {
        const [leaves, verifications, tickets] = await Promise.all([
          api('/leaves/all?status=Pending'),
          api('/tasks/verifications'),
          api('/tickets')
        ]);
        const openTickets = tickets.filter((t) => t.status === 'Open');

        renderOtherPendingLeaves(leaves, leavesWrap);
        renderOtherPendingVerifications(verifications, verifWrap);
        // Same renderer used by the main "Verification requests" page — so
        // Verify / Send for Correction / Updation all work identically from here.
        if (verifTableBody) renderVerificationsTable(verifTableBody, verifications);
        renderOtherPendingTickets(openTickets, ticketsWrap);

        setBadge('otherPendingLeaveBadge', leaves.length);
        setBadge('otherPendingVerificationBadge', verifications.length);
        setBadge('otherPendingTicketsBadge', openTickets.length);

        const total = leaves.length + verifications.length + openTickets.length;
        setBadge('otherPendingBadge', total);
      } catch (err) { showToast(err.message, 'error'); }
    }

    // Small helper for the badge spans on tab buttons (not the sidebar nav
    // badges — those go through setNavBadge).
    function setBadge(elementId, count) {
      const badge = document.getElementById(elementId);
      if (!badge) return;
      badge.hidden = count <= 0;
      badge.textContent = count > 99 ? '99+' : count;
    }

    function renderOtherPendingLeaves(leaves, wrap) {
      if (!leaves.length) {
        wrap.innerHTML = `<div class="empty-state"><span class="emoji">🎉</span>No pending leave requests</div>`;
        return;
      }
      wrap.innerHTML = '';
      leaves.forEach((leave) => {
        const card = document.createElement('div');
        card.className = 'ticket-card';
        card.innerHTML = `
          <div class="ticket-top">
            <span class="pill ${leavePillClass(leave.status)}">${escapeHtml(leave.status)}</span>
          </div>
          <div class="ticket-desc"><strong>${escapeHtml(leave.user?.full_name ?? '—')}</strong> · ${escapeHtml(leaveDateRangeLabel(leave))}</div>
          <p class="ticket-desc">${escapeHtml(leave.reason)}</p>
          <div class="ticket-meta">Applied ${fmtDate(leave.created_at)}</div>
        `;
        wrap.appendChild(card);
      });
    }

    function renderOtherPendingVerifications(tasks, wrap) {
      if (!tasks.length) {
        wrap.innerHTML = `<div class="empty-state"><span class="emoji">🎉</span>No pending verifications</div>`;
        return;
      }
      renderTaskList(wrap, tasks, { showAssignee: true, allowActions: false, verificationMode: true });
    }

    function renderOtherPendingTickets(tickets, wrap) {
      if (!tickets.length) {
        wrap.innerHTML = `<div class="empty-state"><span class="emoji">🎉</span>No open tickets</div>`;
        return;
      }
      wrap.innerHTML = '';
      tickets.forEach((ticket) => {
        const card = document.createElement('div');
        card.className = 'ticket-card';
        const catLabel = TICKET_CATEGORY_LABELS[ticket.category] || ticket.category || '';
        card.innerHTML = `
          <div class="ticket-top">
            <div class="ticket-top-left">
              <span class="pill pill-Pending">${escapeHtml(ticket.status)}</span>
              ${catLabel ? `<span class="ticket-category-chip">${escapeHtml(catLabel)}</span>` : ''}
            </div>
          </div>
          <p class="ticket-desc">${escapeHtml(ticket.description)}</p>
          <div class="ticket-meta">Raised by <strong>${escapeHtml(ticket.raised_by_user?.full_name ?? '—')}</strong> · ${fmtDate(ticket.created_at)}</div>
        `;
        wrap.appendChild(card);
      });
    }

    // renders "My tasks" as a table (desktop). Same columns as All Tasks, minus
    // "Assigned to" (it's always you), since this is the employee's own task list.
    function renderMyTasksTable(tbody, tasks, recurringTasks = []) {
      if ((!tasks || tasks.length === 0) && recurringTasks.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" class="empty-state">${tfIcon('inbox')}No tasks found</td></tr>`;
        return;
      }
      tbody.innerHTML = '';
      tasks.forEach((task, index) => {
        const tr = document.createElement('tr');
        const statusClass = task.status.replace(/\s/g, '');

        // Sr No
        const tdSr = document.createElement('td');
        tdSr.innerHTML = `<span class="sr-number">${index + 1}</span>`;

        // Task details
        const tdDetails = document.createElement('td');
        tdDetails.className = 'task-name-cell';
        tdDetails.innerHTML = buildTaskDetailsHtml(task, { showAssignee: false });

        // Due date + live timer (office-hours aware)
        const tdDate = document.createElement('td');
        tdDate.className = 'task-timer-cell';
        tdDate.style.wordBreak = 'break-word';
        tdDate.dataset.taskTimerId = task.id;
        tdDate.innerHTML = fmtEmployeeTimerHtml(task);

        // Voice note
        const tdVoice = document.createElement('td');
        tdVoice.style.textAlign = 'center';
        if (task.voice_note_url) {
          const a = document.createElement('a');
          a.href = task.voice_note_url; a.target = '_blank'; a.rel = 'noopener';
          a.className = 'media-link'; a.title = 'Play voice note'; a.innerHTML = tfIcon('mic');
          tdVoice.appendChild(a);
        } else {
          tdVoice.innerHTML = `<span class="media-none">—</span>`;
        }

        // Attachment
        const tdAttach = document.createElement('td');
        tdAttach.style.textAlign = 'center';
        if (task.attachment_url) {
          const a = document.createElement('a');
          a.href = task.attachment_url; a.target = '_blank'; a.rel = 'noopener';
          a.className = 'media-link'; a.title = 'View attachment'; a.innerHTML = tfIcon('clip');
          tdAttach.appendChild(a);
        } else {
          tdAttach.innerHTML = `<span class="media-none">—</span>`;
        }

        // Priority
        const tdPriority = document.createElement('td');
        tdPriority.innerHTML = `<span class="pill pill-${task.priority}">${task.priority}</span>`;

        // Status (with verification badge if applicable)
        const tdStatus = document.createElement('td');
        let statusHtml = `<span class="pill pill-${statusClass}">${task.status}</span>`;
        if (isTaskOnHold(task)) {
          const leaveHold = activeLeaveTaskHold(task);
          statusHtml += `<br><span class="pill pill-Pending" style="margin-top:4px">${tfIcon('pause')} ${leaveHold ? 'Leave hold' : 'On hold'}</span>`;
        } else if (task.verification_status === 'Pending Verification') {
          statusHtml += verifyingStatusPillHtml(task);
        } else if (task.verification_status === 'Verified') {
          statusHtml += verifiedStatusPillHtml(task);
        } else if (task.verification_status === 'Verification Rejected') {
          statusHtml += `<br><span class="pill pill-Rejected" style="margin-top:4px">Correction</span>`;
        } else if (hasPendingUpdation(task)) {
          statusHtml += `<br><span class="pill pill-Pending" style="margin-top:4px">${tfIcon('pencil')} Updation</span>`;
        }
        tdStatus.className = 'th-center';
        tdStatus.innerHTML = statusHtml;

        // Actions
        const tdActions = document.createElement('td');
        tdActions.className = 'row-actions';
        const actionGroup = document.createElement('div');
        actionGroup.className = 'my-task-action-group';
        buildPrimaryStatusButtons(task, { showAssignee: false, allowActions: true, withIcons: true })
          .forEach((btn) => actionGroup.appendChild(btn));
        actionGroup.appendChild(buildCardMenuElement(task, { showAssignee: false, myTasksActionStyle: true }));
        tdActions.appendChild(actionGroup);

        tr.append(tdSr, tdDetails, tdDate, tdVoice, tdAttach, tdPriority, tdStatus, tdActions);
        tbody.appendChild(tr);
      });

      // Recurring tasks assigned to the admin personally — merged into this
      // same table (continuing the Sr No count) rather than a separate section,
      // with a 🔁 marker on the task details so they're still easy to spot.
      recurringTasks.forEach((task, i) => {
        const tr = document.createElement('tr');
        const inst = task.instance;
        const checkpoints = (task.checkpoints || []).sort((a, b) => a.sort_order - b.sort_order);
        const completedIds = inst
          ? (inst.recurring_task_checkpoint_completions || []).map((c) => c.checkpoint_id)
          : [];
        const isCompleted = inst?.status === 'Completed' || inst?.status === 'NotApplicable';
        const isNa = inst?.status === 'NotApplicable';
        const completedOverdue = inst?.status === 'Completed' && isRecurringCompletionOverdue(task);
        const activeTimer = recurringTimerInfo(task);
        const isOverdue = isRecurringTaskOverdue(task) && !isCompleted;
        const statusText = isNa ? 'Not Applicable'
          : isCompleted ? (completedOverdue ? 'Completed (Overdue)' : 'Completed')
            : activeTimer ? (activeTimer.overdue ? 'Overdue' : 'In Progress')
              : checkpoints.length === 0 ? (isOverdue ? 'Pending (overdue)' : 'Pending')
                : `Pending (${completedIds.length}/${checkpoints.length} done)${isOverdue ? ' — overdue' : ''}`;
        const pillClass = isNa ? 'pill-InProgress'
          : isCompleted ? (completedOverdue ? 'pill-Rejected' : 'pill-Completed')
            : activeTimer ? (activeTimer.overdue ? 'pill-Rejected' : 'pill-InProgress')
              : isOverdue ? 'pill-Rejected'
                : 'pill-InProgress';

        const tdSr = document.createElement('td');
        tdSr.innerHTML = `<span class="sr-number">${tasks.length + i + 1}</span>`;

        const tdDetails = document.createElement('td');
        tdDetails.className = 'task-name-cell';
        tdDetails.innerHTML = `
          <div class="task-detail-line"><span class="pill pill-InProgress" style="font-size:10px">${tfIcon('repeat')} Recurring</span></div>
          <div class="task-detail-line"><strong>${escapeHtml(task.description ?? '')}</strong></div>
          ${task.project ? `<div class="task-detail-line"><span class="task-detail-label">Project:</span> ${escapeHtml(task.project.name)}</div>` : ''}
          ${task.task_type ? `<div class="task-detail-line"><span class="task-detail-label">Type:</span> ${escapeHtml(task.task_type.name)}</div>` : ''}
        `;

        const tdDate = document.createElement('td');
        tdDate.style.wordBreak = 'break-word';
        tdDate.textContent = fmtDateOnly(task.due_date);

        const tdVoice = document.createElement('td');
        tdVoice.style.textAlign = 'center';
        tdVoice.innerHTML = `<span class="media-none">—</span>`;

        const tdAttach = document.createElement('td');
        tdAttach.style.textAlign = 'center';
        tdAttach.innerHTML = `<span class="media-none">—</span>`;

        const tdPriority = document.createElement('td');
        tdPriority.innerHTML = `<span class="media-none">—</span>`;

        const tdStatus = document.createElement('td');
        tdStatus.innerHTML = `<span class="pill ${pillClass}"${activeTimer ? ` data-recurring-status-due="${escapeHtml(activeTimer.dueAt)}"` : ''}>${escapeHtml(statusText)}</span>${recurringTimerMarkup(task)}`;

        const tdActions = document.createElement('td');
        tdActions.className = 'row-actions';
        const actionGroup = document.createElement('div');
        actionGroup.className = 'my-task-action-group';
        if (!isCompleted) {
          appendRecurringActionButtons(actionGroup, task, inst, checkpoints, loadMyTasks);
        }
        tdActions.appendChild(actionGroup);

        tr.append(tdSr, tdDetails, tdDate, tdVoice, tdAttach, tdPriority, tdStatus, tdActions);
        tbody.appendChild(tr);
      });
    }

    // ─── shared task card rendering (My Tasks / Verifications) ───────────────────
    function renderTaskList(container, tasks, {
      showAssignee,
      allowActions,
      verificationMode = false,
      overdueMode = false,
    }) {
      if (!tasks || tasks.length === 0) {
        container.innerHTML = `<div class="empty-state">${tfIcon('inbox')}No tasks found</div>`;
        return;
      }
      container.classList.add('task-list');
      container.innerHTML = '';
      tasks.forEach((task) => container.appendChild(renderTaskCard(task, {
        showAssignee,
        allowActions,
        verificationMode,
        overdueMode,
      })));
    }

    function getDeadlineHtml(task, showAssignee, useCreatedDate = false) {
      if (useCreatedDate) return fmtEmployeeTimerHtml(task);
      return plannedDateCellHtml(task);
    }

    function verifyingStatusPillHtml(task) {
      const who = task.verifier?.full_name || task.verifier_user?.full_name || '';
      const label = who
        ? `${tfIcon('hourglass')} Verifying · ${escapeHtml(who)}`
        : `${tfIcon('hourglass')} Verifying`;
      return `<br><span class="pill pill-PendingVerification" style="margin-top:4px" title="${who ? `Verifier: ${escapeHtml(who)}` : ''}">${label}</span>`;
    }

    function verifiedStatusPillHtml(task) {
      const who =
        task.verified_by_user?.full_name ||
        task.verifier?.full_name ||
        task.verifier_user?.full_name ||
        '';
      const label = who
        ? `${tfIcon('done')} Verified by ${escapeHtml(who)}`
        : `${tfIcon('done')} Verified`;
      return `<br><span class="pill pill-Completed" style="margin-top:4px" title="${who ? `Verified by: ${escapeHtml(who)}` : ''}">${label}</span>`;
    }

    function verificationBadgeHtml(task) {
      if (hasPendingUpdation(task)) {
        return `<span class="pill pill-Pending" style="font-size:0.7rem">📝 Updation Required</span>`;
      }
      if (task.status === 'Ticket Raised') {
        return `<span class="pill pill-Pending" style="font-size:0.7rem">🎫 Ticket Raised</span>`;
      }
      if (task.verification_status === 'Pending Verification') {
        return `<div class="verify-badge pending">⏳ Sent for verification to <strong>${escapeHtml(task.verifier?.full_name ?? '—')}</strong></div>`;
      }
      if (task.verification_status === 'Verification Rejected') {
        return `<div class="verify-badge rejected">Correction${task.verification_note ? `: ${escapeHtml(task.verification_note)}` : ''}</div>`;
      }
      if (task.verification_status === 'Verified') {
        const verifiedBy =
          task.verified_by_user?.full_name ||
          task.verifier?.full_name ||
          '—';
        const stars = task.rating
          ? `<div style="margin-top:2px;color:#f5a623;font-size:0.95rem" title="Overall rating ${task.rating}/5">${ratingStarsText(task.rating)} <span style="color:#666;font-size:0.75rem">${task.rating}/5</span></div>`
          : '';
        const qa = task.rating_answers
          ? `<div style="font-size:0.72rem;color:#666;margin-top:2px">${RATING_QUESTIONS.map((q) => `${escapeHtml(q.short || q.label)}: ${Number(task.rating_answers[q.key]) || '—'}/5`).join(' · ')}</div>`
          : '';
        const fb = task.rating_feedback
          ? `<div style="font-size:0.78rem;margin-top:3px">💬 ${escapeHtml(task.rating_feedback)}</div>`
          : '';
        return `<div class="verify-badge verified">✅ Verified by <strong>${escapeHtml(verifiedBy)}</strong>${stars}${qa}${fb}</div>`;
      }
      return '';
    }

    function isMdoOfficeUser(user = state.user) {
      const dept = String(user?.department || '').toLowerCase().trim();
      return dept === 'mdo office' || /\bmdo\b/.test(dept);
    }

    function buildCardMenuItems(task, { showAssignee }) {
      const isActuallyMine = task.assigned_to_user?.id === state.user.id;
      const canManageThisTask = state.user.role === 'admin' || isActuallyMine;
      const isPendingVerification = task.verification_status === 'Pending Verification';
      const isOnHold = isTaskOnHold(task);
      const isAdminManaging = showAssignee && state.user.role === 'admin';
      const isMdoOffice = isMdoOfficeUser();
      const isTicketRaised = task.status === 'Ticket Raised';
      const isReschedulePending = task.reschedule_status === 'Pending';
      // Employees may send only one reschedule request per task
      const hasRescheduleRequest = !!task.reschedule_requested_at;
      const items = [];

      if (!isAdminManaging && !isMdoOffice && task.status === 'Pending') {
        return items;
      }

      // Admin (all tasks) + MDO OFFICE emp (own tasks): mark complete like admin
      if (
        task.status !== 'Completed'
        && (isAdminManaging || (isMdoOffice && isActuallyMine))
      ) {
        items.push({
          label: 'Mark as done', legacyLabel: '✅ Mark as done', icon: 'done',
          actionClass: 'menu-action-success', onClick: () => updateStatus(task.id, 'Completed')
        });
      }

      if (isAdminManaging) {
        items.push({
          label: 'Reschedule', legacyLabel: '🗓️ Reschedule', icon: 'calendar',
          actionClass: 'menu-action-info', onClick: () => openRescheduleModal(task)
        });
        items.push({
          label: 'Reassign', legacyLabel: '🔁 Reassign', icon: 'users',
          actionClass: 'menu-action-info', onClick: () => openReassignModal(task.id)
        });
        if (task.status !== 'Rejected') {
          items.push({
            label: 'Reject task', legacyLabel: '❌ Reject task', icon: 'close',
            actionClass: 'menu-action-danger', onClick: () => {
              const reason = prompt('Reason for rejecting this task (optional):') || '';
              updateStatus(task.id, 'Rejected', reason);
            }
          });
        }
      } else if (isOnHold && isActuallyMine && canShowResumeForTask(task)) {
        items.push({
          label: 'Resume task', legacyLabel: '▶️ Resume task', icon: 'play',
          actionClass: 'menu-action-success', onClick: () => resumeTask(task.id)
        });
      } else if (
        !isOnHold
        && task.status === 'In Progress'
        && isActuallyMine
        && task.accepted_at
        && Number(task.hours_to_complete) > 0
        && !isPendingVerification
        && !isTicketRaised
        && !isReschedulePending
        && canShowHoldForTask(task)
      ) {
        items.push({
          label: 'Hold task', legacyLabel: '⏸ Hold task', icon: 'pause',
          actionClass: 'menu-action-warning', onClick: () => holdTask(task.id)
        });
      }

      // Emp-only: request reschedule (admin uses direct Reschedule above — no approve step)
      if (
        !isAdminManaging
        && state.user.role !== 'admin'
        && task.rescheduling_possible
        && task.status !== 'Completed'
        && !isPendingVerification
        && !isOnHold
        && canManageThisTask
      ) {
        if (isTicketRaised) {
          items.push({
            label: 'Reschedule blocked — ticket raised', legacyLabel: '🗓️ Reschedule blocked — ticket raised',
            icon: 'calendar', actionClass: 'menu-action-muted', disabled: true
          });
        } else if (isReschedulePending) {
          items.push({
            label: 'Reschedule request pending…', legacyLabel: '🗓️ Reschedule request pending…',
            icon: 'calendar', actionClass: 'menu-action-muted', disabled: true
          });
        } else if (hasRescheduleRequest) {
          items.push({
            label: 'Reschedule already requested', legacyLabel: '🗓️ Reschedule already requested',
            icon: 'calendar', actionClass: 'menu-action-muted', disabled: true
          });
        } else {
          items.push({
            label: 'Request reschedule', legacyLabel: '🗓️ Request reschedule', icon: 'calendar',
            actionClass: 'menu-action-info', onClick: () => openReschedRequestModal(task.id)
          });
        }
      }

      if (task.status !== 'Completed' && !isPendingVerification && !isOnHold && canManageThisTask) {
        if (isTicketRaised) {
          items.push({
            label: 'Verification blocked — ticket raised', legacyLabel: '🔎 Verification blocked — ticket raised',
            icon: 'verify', actionClass: 'menu-action-muted', disabled: true
          });
        } else if (isReschedulePending) {
          items.push({
            label: 'Verification blocked — reschedule pending', legacyLabel: '🔎 Verification blocked — reschedule pending',
            icon: 'verify', actionClass: 'menu-action-muted', disabled: true
          });
        } else {
          items.push({
            label: 'Send for verification', legacyLabel: '🔎 Send for verification', icon: 'verify',
            actionClass: 'menu-action-success', onClick: () => openVerifyModal(task.id)
          });
        }
      }
      items.push({
        label: 'Raise a ticket', legacyLabel: '🎫 Raise a ticket', icon: 'ticket',
        actionClass: 'menu-action-danger', onClick: () => openTicketModal(task.id, task.description, task.project?.name)
      });
      return items;
    }

    function buildPrimaryStatusButtons(task, { showAssignee, allowActions, withIcons = false }) {
      const isOwnTask = state.user.role !== 'admin' || (showAssignee === false);
      const isPendingVerification = task.verification_status === 'Pending Verification';
      const isOnHold = isTaskOnHold(task);
      const isAdminManaging = showAssignee && state.user.role === 'admin';
      const canAct = allowActions && (state.user.role === 'admin' || isOwnTask)
        && task.status !== 'Completed' && !isPendingVerification && !isAdminManaging;
      const buttons = [];
      const makeButton = (className, label, icon, onClick) => (
        withIcons
          ? makeIconActionBtn(className, label, tfIcon(icon), onClick)
          : makeActionBtn(className, label, onClick)
      );
      const isDeliverable = String(task.task_type?.name || '').trim().toLowerCase() === 'deliverable';
      if (!canAct) return buttons;
      // Always allow Resume when on hold so a lone held task never gets stuck
      if (isOnHold && isOwnTask) {
        if (!activeLeaveTaskHold(task)) {
          buttons.push(makeButton('action-start', 'Resume', 'play', () => resumeTask(task.id)));
        }
        return buttons;
      }
      if (task.status === 'Pending') {
        buttons.push(makeButton(
          'action-start',
          isDeliverable ? 'Start Task' : 'Accept',
          isDeliverable ? 'play' : 'done',
          () => openAcceptCheckpointGate(task)
        ));
        buttons.push(makeButton('action-reject', 'Reject', 'close', () => {
          const reason = prompt('Reason for rejecting this task (optional):') || '';
          updateStatus(task.id, 'Rejected', reason);
        }));
      }
      if (task.status === 'In Progress' && (state.user.role === 'admin' || isMdoOfficeUser())) {
        buttons.push(makeButton('action-complete', 'Mark complete', 'done', () => updateStatus(task.id, 'Completed')));
      }
      if (task.status === 'Rejected' && state.user.role === 'admin') {
        buttons.push(makeButton('action-start', 'Re-open', 'repeat', () => updateStatus(task.id, 'Pending')));
      }
      return buttons;
    }

    function buildCardMenuElement(task, { showAssignee, myTasksActionStyle = false }) {
      const wrap = document.createElement('div'); wrap.className = 'card-menu';
      if (myTasksActionStyle) wrap.classList.add('my-task-actions-menu');
      if (myTasksActionStyle && !task.accepted_at) return wrap;
      const items = buildCardMenuItems(task, { showAssignee });
      if (items.length === 0) return wrap; // nothing to show — keep an empty wrapper for layout
      const menuBtn = document.createElement('button');
      menuBtn.type = 'button'; menuBtn.className = 'card-menu-btn';
      menuBtn.setAttribute('aria-label', 'More options');
      menuBtn.innerHTML = myTasksActionStyle ? tfIcon('more') : '⋮';
      const menuList = document.createElement('div');
      menuList.className = 'card-menu-list'; menuList.hidden = true;

      items.forEach((item) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `card-menu-item${myTasksActionStyle && item.actionClass ? ` ${item.actionClass}` : ''}`;
        if (myTasksActionStyle && item.icon) {
          btn.innerHTML = `${tfIcon(item.icon)}<span>${escapeHtml(item.label)}</span>`;
        } else {
          btn.textContent = item.legacyLabel || item.label;
        }
        if (item.disabled) {
          btn.disabled = true;
        } else {
          btn.addEventListener('click', () => { menuList.hidden = true; item.onClick(); });
        }
        menuList.appendChild(btn);
      });

      menuBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        document.querySelectorAll('.card-menu-list').forEach((l) => { if (l !== menuList) l.hidden = true; });
        const willShow = menuList.hidden;
        menuList.hidden = !menuList.hidden;
        if (willShow) positionCardMenu(menuBtn, menuList);
      });
      wrap.appendChild(menuBtn); wrap.appendChild(menuList);
      return wrap;
    }

    function renderTaskCard(task, {
      showAssignee,
      allowActions,
      verificationMode = false,
      overdueMode = false,
      useCreatedDueDate = false,
      myTasksActionStyle = false
    }) {
      const card = document.createElement('div');
      card.className = `task-card priority-${task.priority}`;
      const statusClass = task.status.replace(/\s/g, '');
      card.innerHTML = `
        <div class="task-card-top">
          <div>
            <div class="task-card-project">${escapeHtml(task.project?.name ?? '—')}</div>
            <div class="task-card-type">${escapeHtml(task.task_type?.name ?? '—')} · ${escapeHtml(task.department?.name ?? '—')}</div>
          </div>
          <span class="pill pill-${task.priority}">${task.priority}</span>
        </div>
        <p class="task-card-desc">${escapeHtml(task.description)}</p>
        <div class="task-meta task-meta-due">
          <span class="task-meta-due-label">${overdueMode ? 'Due / overdue' : 'Due'}</span>
          <div class="task-timer-wrap"${overdueMode ? '' : ` data-task-timer-card-id="${task.id}"`}>${overdueMode ? fmtOverdueDateCell(task) : useCreatedDueDate ? fmtEmployeeTimerHtml(task) : plannedDateCellHtml(task)}</div>
        </div>
        ${verificationMode ? `<div class="assigned-line">Sent for verification: <strong>${escapeHtml(
        (task.sent_for_verification_at || task.first_sent_for_verification_at)
          ? fmtSheetDateTime(task.sent_for_verification_at || task.first_sent_for_verification_at)
          : '—'
      )}</strong></div>` : ''}
        ${verificationMode ? `<div class="assigned-line">Pending with: <strong>${escapeHtml(task.verifier?.full_name ?? '—')}</strong></div>` : ''}
        <div class="task-meta task-meta-files">
          ${task.attachment_url ? `<a class="attachment-link" href="${task.attachment_url}" target="_blank" rel="noopener">📎 Attachment</a>` : ''}
          ${task.voice_note_url ? `<a class="attachment-link" href="${task.voice_note_url}" target="_blank" rel="noopener">🎤 Voice note</a>` : ''}
        </div>
        ${showAssignee ? `<div class="assigned-line">Assigned to <strong>${escapeHtml(task.assigned_to_user?.full_name ?? '—')}</strong> by ${escapeHtml(task.assigned_by_user?.full_name ?? '—')}</div>` : ''}
        ${showAssignee ? `<div class="assigned-line">Assigned at <strong>${timestampDateCellHtml(taskAssignedAt(task))}</strong></div>` : ''}
        ${showAssignee ? `<div class="assigned-line">Completed on <strong>${timestampDateCellHtml(taskCompletedOn(task))}</strong></div>` : ''}
        ${task.status_note ? `<div class="assigned-line">${escapeHtml(task.status_note)}</div>` : ''}
        ${verificationBadgeHtml(task)}
        <div class="task-card-footer">
          <span class="pill pill-${statusClass}">${task.status}</span>
          <div class="task-actions"></div>
        </div>
      `;
      if (allowActions && !verificationMode) {
        card.querySelector('.task-card-top').appendChild(buildCardMenuElement(task, { showAssignee, myTasksActionStyle }));
      }
      const actionsEl = card.querySelector('.task-actions');
      if (verificationMode) {
        if (verificationHasStarted(task)) {
          startVerificationInline(task, actionsEl);
        } else {
          const startBtn = makeIconActionBtn('action-start', 'Start Verification', VERIFY_ICON_START, async () => {
            await clickStartVerification(task, actionsEl, startBtn);
          });
          actionsEl.appendChild(startBtn);
          appendForwardVerificationBtn(actionsEl, task);
          appendUpdationVerificationBtn(actionsEl, task);
        }
        return card;
      }

      buildPrimaryStatusButtons(task, { showAssignee, allowActions, withIcons: myTasksActionStyle })
        .forEach((btn) => actionsEl.appendChild(btn));
      return card;
    }
    // The dropdown menu (.card-menu-list) is position:fixed with no explicit
    // top/left, so it relies on the browser's implicit "static position" —
    // fragile, and it can end up off-screen or collapsed to nothing whenever an
    // ancestor's layout/width changes (e.g. table column width tweaks). This
    // sets real viewport coordinates instead, so it always shows up right next
    // to the button that opened it, regardless of table layout.
    function positionCardMenu(menuBtn, menuList) {
      const rect = menuBtn.getBoundingClientRect();
      const menuWidth = menuList.offsetWidth || 200;
      let left = rect.right - menuWidth;
      left = Math.min(left, window.innerWidth - menuWidth - 8);
      left = Math.max(8, left);

      let top = rect.bottom + 4;
      const menuHeight = menuList.offsetHeight || 160;
      if (top + menuHeight > window.innerHeight - 8) {
        top = rect.top - menuHeight - 4;
        if (top < 8) top = 8;
      }
      menuList.style.top = `${top}px`;
      menuList.style.left = `${left}px`;
    }

    function makeActionBtn(cls, label, onClick) {
      const btn = document.createElement('button');
      btn.className = `action-btn ${cls}`; btn.textContent = label;
      btn.addEventListener('click', onClick);
      return btn;
    }

    const VERIFY_ICON_START = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M10.2 8.4v7.2L16.2 12 10.2 8.4z" fill="currentColor"/></svg>';
    const VERIFY_ICON_SEND = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h12.5M12.5 7l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    function makeIconActionBtn(cls, label, icon, onClick) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `action-btn ${cls}`;
      btn.innerHTML = `${icon}<span>${label}</span>`;
      btn.addEventListener('click', onClick);
      return btn;
    }

    function fillStartVerificationBtn(btn) {
      if (!btn) return;
      btn.innerHTML = `${VERIFY_ICON_START}<span>Start Verification</span>`;
    }

    async function updateStatus(taskId, status, status_note, extra = {}) {
      try {
        await api(`/tasks/${taskId}/status`, { method: 'PATCH', body: { status, status_note, ...extra } });
        const durationMinutes = Number(extra.work_duration_minutes);
        const durationLabel = Number.isSafeInteger(durationMinutes) && durationMinutes > 0
          ? `${Math.floor(durationMinutes / 60)}h ${durationMinutes % 60}m`
          : null;
        showToast(
          status === 'In Progress' && durationLabel
            ? `Task started · ${durationLabel} to complete`
            : 'Task updated ✅',
          'success'
        );
        reloadCurrentTaskView();
        refreshNavBadges();
        
      } catch (err) { showToast(err.message, 'error'); }
    }


    async function holdTask(taskId) {
      try {
        await api(`/tasks/${taskId}/hold`, { method: 'PATCH' });
        showToast('Task on hold — timer paused ⏸', 'success');
        reloadCurrentTaskView();
        refreshNavBadges();
      } catch (err) { showToast(err.message, 'error'); }
    }

    async function resumeTask(taskId) {
      try {
        await api(`/tasks/${taskId}/resume`, { method: 'PATCH' });
        showToast('Task resumed — countdown restarted ▶', 'success');
        reloadCurrentTaskView();
        refreshNavBadges();
      } catch (err) { showToast(err.message, 'error'); }
    }

    function reloadCurrentTaskView() {
      if (state.activeView === 'all') loadAllTasks({ quiet: true });
      else if (state.activeView === 'my') loadMyTasks({ quiet: true });
      else if (state.activeView === 'overdue') loadOverdueTasks({ quiet: true });
      else if (state.activeView === 'verifications') loadVerifications({ quiet: true });
      else if (state.activeView === 'reschedule-requests') loadRescheduleRequests({ quiet: true });
    }

    document.addEventListener('click', () => {
      document.querySelectorAll('.card-menu-list').forEach((l) => { l.hidden = true; });
    });

    let taskCpModalMode = 'assign';

    async function openAssignCheckpointGate() {
      taskCpModalMode = 'assign';
      const typeId = els.fTaskType.value;
      const typeName = els.fTaskType.options[els.fTaskType.selectedIndex]?.text || 'this task type';
      const taskType = state.master.taskTypes.find((type) => String(type.id) === String(typeId));
      let canEditTemplate = taskType?.is_default === false;
      const templateControlsHtml = `<div class="row-actions" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
          <button type="button" class="ghost-btn-text" data-cp-template-action="add">+ Add checkpoint</button>
          <button type="button" class="primary-btn primary-btn-inline" data-cp-template-action="save" disabled>Save checkpoint changes</button>
        </div>
        <div data-cp-template-editor hidden style="display:flex;gap:8px;margin-top:8px">
          <input type="text" data-cp-template-input class="checkpoint-input" placeholder="New checkpoint label…" />
          <button type="button" class="ghost-btn-text" data-cp-template-action="confirm-add">Add</button>
        </div>`;
      const modal = document.getElementById('taskCpModal');
      const listEl = document.getElementById('taskCpModalList');
      const controlsEl = document.getElementById('taskCpTemplateControls');
      const typeNotice = document.getElementById('taskCpTypeNotice');
      const msgEl = document.getElementById('taskCpModalMsg');
      const titleEl = document.getElementById('taskCpModalTitle');
      const assignBtn = document.getElementById('submitTaskCpModal');
      if (!modal || !listEl) {
        showFormMsg(els.addTaskMsg, 'Could not open checkpoint popup');
        return;
      }
      if (titleEl) titleEl.textContent = `Checkpoints — ${typeName}`;
      const subEl = document.getElementById('taskCpModalSub');
      if (subEl) subEl.textContent = 'Tick every checkpoint. The task is assigned only after all are ticked.';
      if (msgEl) { msgEl.hidden = true; msgEl.textContent = ''; }
      if (typeNotice) {
        typeNotice.hidden = taskType?.is_default !== undefined;
        typeNotice.textContent = 'Task type category is unavailable. Apply the task-type checkpoint migration and deploy the updated backend before editing checkpoints.';
      }
      listEl.innerHTML = '<p class="form-note">Loading checkpoints…</p>';
      if (controlsEl) {
        controlsEl.hidden = !canEditTemplate;
        controlsEl.innerHTML = canEditTemplate ? templateControlsHtml : '';
      }
      if (assignBtn) {
        assignBtn.textContent = 'Assign task';
        assignBtn.disabled = true;
        assignBtn.hidden = false;
      }
      modal.hidden = false;

      let labels = [];
      let checked = [];
      let editingIndex = -1;
      let templateDirty = false;
      const syncAssignBtn = () => {
        const boxes = [...listEl.querySelectorAll('input[type=checkbox]')];
        const allTicked = editingIndex === -1 && (boxes.length === 0 || boxes.every((box) => box.checked));
        if (assignBtn) assignBtn.disabled = !allTicked || templateDirty;
        if (msgEl) {
          if (templateDirty) {
            msgEl.textContent = 'Save checkpoint changes before assigning this task.';
            msgEl.hidden = false;
          } else if (!allTicked) {
            msgEl.textContent = 'Tick every checkpoint to assign this task.';
            msgEl.hidden = false;
          } else {
            msgEl.hidden = true;
            msgEl.textContent = '';
          }
        }
      };
      const syncTemplateSaveButton = () => {
        controlsEl?.querySelector('[data-cp-template-action="save"]')?.toggleAttribute('disabled', !templateDirty);
      };
      const renderLabels = () => {
        if (!labels.length) {
          const emptyMessage = canEditTemplate
            ? 'No checkpoints for this task type. Add them here or assign it now.'
            : 'No checkpoints for this task type. You can assign it now.';
          listEl.innerHTML = `<p class="form-note">${emptyMessage}</p>`;
          syncAssignBtn();
          return;
        }
        listEl.innerHTML = `<div class="checkpoint-list">${labels.map((label, i) => `
          <label class="checkpoint-item" style="display:flex;align-items:center;gap:8px">
            <input type="checkbox" data-cp-index="${i}" ${checked[i] ? 'checked' : ''} ${editingIndex === i ? 'disabled' : ''} />
            ${editingIndex === i
              ? `<input type="text" class="checkpoint-input" data-cp-edit-value value="${escapeHtml(label)}" />
                <button type="button" class="ghost-btn-text" data-cp-action="save-edit" data-cp-index="${i}">Save</button>
                <button type="button" class="ghost-btn-text" data-cp-action="cancel-edit">Cancel</button>`
              : `<span style="flex:1">${escapeHtml(label)}</span>
                ${canEditTemplate ? `<button type="button" class="ghost-btn-text" data-cp-action="edit" data-cp-index="${i}">Edit</button>
                <button type="button" class="ghost-btn-text" data-cp-action="delete" data-cp-index="${i}">Delete</button>` : ''}`}
          </label>`).join('')}</div>`;
        syncAssignBtn();
      };
      try {
        const template = await api(`/master/task-types/${typeId}/checkpoints`);
        labels = (template || []).map((r) => r.label).filter(Boolean);
        checked = labels.map(() => false);
        if (!canEditTemplate && state.user.role === 'admin' && labels.length === 0) {
          canEditTemplate = true;
          if (controlsEl) {
            controlsEl.hidden = false;
            controlsEl.innerHTML = templateControlsHtml;
          }
        }
      } catch (err) {
        listEl.innerHTML = '';
        const hint = /permission|403|add task/i.test(err.message || '')
          ? ' (Add task permission ke baad logout → login zaroor karo.)'
          : '';
        if (msgEl) { msgEl.textContent = (err.message || 'Could not load checkpoints') + hint; msgEl.hidden = false; }
        if (assignBtn) assignBtn.disabled = true;
        return;
      }

      renderLabels();
      syncTemplateSaveButton();

      listEl.onclick = (event) => {
        const button = event.target.closest('button[data-cp-action]');
        if (!button) return;
        const index = Number(button.dataset.cpIndex);
        switch (button.dataset.cpAction) {
          case 'edit':
            editingIndex = index;
            renderLabels();
            listEl.querySelector('[data-cp-edit-value]')?.focus();
            break;
          case 'cancel-edit':
            editingIndex = -1;
            renderLabels();
            break;
          case 'save-edit': {
            const value = listEl.querySelector('[data-cp-edit-value]')?.value.trim();
            if (!value) {
              if (msgEl) { msgEl.textContent = 'Checkpoint label cannot be empty.'; msgEl.hidden = false; }
              return;
            }
            labels[index] = value;
            checked[index] = false;
            editingIndex = -1;
            templateDirty = true;
            renderLabels();
            syncTemplateSaveButton();
            break;
          }
          case 'delete':
            labels.splice(index, 1);
            checked.splice(index, 1);
            templateDirty = true;
            renderLabels();
            syncTemplateSaveButton();
            break;
        }
      };
      listEl.onchange = (event) => {
        const box = event.target.closest('input[type=checkbox][data-cp-index]');
        if (!box) return;
        checked[Number(box.dataset.cpIndex)] = box.checked;
        box.closest('.checkpoint-item')?.classList.toggle('cp-done', box.checked);
        syncAssignBtn();
      };
      if (controlsEl && canEditTemplate) {
        controlsEl.onclick = async (event) => {
          const button = event.target.closest('button[data-cp-template-action]');
          if (!button) return;
          const action = button.dataset.cpTemplateAction;
          if (action === 'add') {
            const editor = controlsEl.querySelector('[data-cp-template-editor]');
            if (editor) editor.hidden = false;
            controlsEl.querySelector('[data-cp-template-input]')?.focus();
            return;
          }
          if (action === 'confirm-add') {
            const input = controlsEl.querySelector('[data-cp-template-input]');
            const value = input?.value.trim();
            if (!value) {
              if (msgEl) { msgEl.textContent = 'Checkpoint label cannot be empty.'; msgEl.hidden = false; }
              return;
            }
            labels.push(value);
            checked.push(false);
            templateDirty = true;
            if (input) input.value = '';
            const editor = controlsEl.querySelector('[data-cp-template-editor]');
            if (editor) editor.hidden = true;
            renderLabels();
            syncTemplateSaveButton();
            return;
          }
          if (action === 'save' && templateDirty) {
            button.disabled = true;
            try {
              await api(`/master/task-types/${typeId}/checkpoints`, { method: 'PUT', body: { labels } });
              templateDirty = false;
              checked = labels.map(() => false);
              if (msgEl) { msgEl.hidden = true; msgEl.textContent = ''; }
              renderLabels();
              syncTemplateSaveButton();
              showToast('Checkpoints saved on this task type', 'success');
            } catch (err) {
              if (msgEl) { msgEl.textContent = err.message || 'Could not save checkpoints'; msgEl.hidden = false; }
              syncTemplateSaveButton();
            }
          }
        };
      }
    }

    // Accepting uses the same tick-box popup as assigning: every checkpoint of the task
    // must be ticked. Submitting saves the ticks, then the task starts.
    let pendingAccept = null;
    function isDeliverableTask(task) {
      return String(task?.task_type?.name || '').trim().toLowerCase() === 'deliverable';
    }

    function askDeliverableWorkDuration() {
      return new Promise((resolve) => {
        const wrap = document.createElement('div');
        wrap.className = 'modal-backdrop';
        wrap.innerHTML = `
          <div class="modal" role="dialog" aria-modal="true" aria-label="Deliverable task duration">
            <div class="modal-header">
              <h3>Start deliverable task</h3>
              <button type="button" class="modal-close" aria-label="Close">&times;</button>
            </div>
            <form class="modal-body">
              <p>How long do you expect this task to take? It will show as overdue if it is not completed within this time.</p>
              <div class="field">
                <label for="deliverableDurationUnit">Duration unit</label>
                <select id="deliverableDurationUnit">
                  <option value="hours">Hours</option>
                  <option value="minutes">Minutes</option>
                </select>
              </div>
              <div class="field">
                <label for="deliverableDurationValue">Expected duration</label>
                <input id="deliverableDurationValue" type="number" min="1" step="1" required inputmode="numeric" />
              </div>
              <p class="form-error" hidden></p>
              <div class="modal-actions">
                <button type="button" class="ghost-btn-text" data-act="cancel">Cancel</button>
                <button type="submit" class="primary-btn primary-btn-inline">Start Task</button>
              </div>
            </form>
          </div>`;
        const close = (value) => {
          wrap.remove();
          resolve(value);
        };
        const unitInput = wrap.querySelector('#deliverableDurationUnit');
        const durationInput = wrap.querySelector('#deliverableDurationValue');
        const msg = wrap.querySelector('.form-error');
        wrap.querySelector('.modal-close').addEventListener('click', () => close(null));
        wrap.querySelector('[data-act="cancel"]').addEventListener('click', () => close(null));
        wrap.querySelector('form').addEventListener('submit', (event) => {
          event.preventDefault();
          const value = Number(durationInput.value);
          if (!Number.isSafeInteger(value) || value <= 0) {
            msg.textContent = 'Enter a whole duration greater than 0.';
            msg.hidden = false;
            return;
          }
          const durationMinutes = unitInput.value === 'hours' ? value * 60 : value;
          if (!Number.isSafeInteger(durationMinutes) || durationMinutes <= 0) {
            msg.textContent = 'The selected duration is too large.';
            msg.hidden = false;
            return;
          }
          close(durationMinutes);
        });
        document.body.appendChild(wrap);
        durationInput.focus();
      });
    }

    async function openAcceptCheckpointGate(task) {
      const modal = document.getElementById('taskCpModal');
      const listEl = document.getElementById('taskCpModalList');
      const controlsEl = document.getElementById('taskCpTemplateControls');
      const typeNotice = document.getElementById('taskCpTypeNotice');
      const msgEl = document.getElementById('taskCpModalMsg');
      const titleEl = document.getElementById('taskCpModalTitle');
      const subEl = document.getElementById('taskCpModalSub');
      const submitBtn = document.getElementById('submitTaskCpModal');
      if (!modal || !listEl || !submitBtn) {
        showToast('Could not open checkpoint popup', 'error');
        return;
      }

      taskCpModalMode = 'accept';
      pendingAccept = { task };
      if (titleEl) titleEl.textContent = `Checkpoints — ${task.task_type?.name || 'Task'}`;
      if (subEl) subEl.textContent = 'Tick every checkpoint. The task starts only after all are ticked.';
      if (controlsEl) controlsEl.hidden = true;
      if (typeNotice) typeNotice.hidden = true;
      if (msgEl) { msgEl.hidden = true; msgEl.textContent = ''; }
      listEl.innerHTML = '<p class="form-note">Loading checkpoints…</p>';
      submitBtn.textContent = isDeliverableTask(task) ? 'Start Task' : 'Accept task';
      submitBtn.disabled = true;
      submitBtn.hidden = false;
      modal.hidden = false;

      try {
        const checkpoints = await api(`/tasks/${task.id}/checkpoints`);
        const ordered = [...(checkpoints || [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
        listEl.innerHTML = ordered.length
          ? `<div class="checkpoint-list">${ordered.map((cp, index) => `
              <label class="checkpoint-item${cp.is_done ? ' cp-done' : ''}" style="display:flex;align-items:center;gap:8px">
                <input type="checkbox" data-cp-index="${index}" data-cp-id="${escapeHtml(String(cp.id))}" ${cp.is_done ? 'checked' : ''} />
                <span style="flex:1">${escapeHtml(cp.label || 'Checkpoint')}</span>
              </label>`).join('')}</div>`
          : '<p class="form-note">No checkpoints for this task. Accept to continue.</p>';

        const syncAccept = () => {
          const boxes = [...listEl.querySelectorAll('input[type="checkbox"][data-cp-index]')];
          const allChecked = boxes.every((box) => box.checked);
          submitBtn.disabled = !allChecked;
          if (msgEl) {
            msgEl.textContent = allChecked ? '' : 'Tick every checkpoint to accept this task.';
            msgEl.hidden = allChecked;
          }
        };
        listEl.onchange = (event) => {
          const box = event.target.closest('input[type="checkbox"][data-cp-index]');
          if (!box) return;
          box.closest('.checkpoint-item')?.classList.toggle('cp-done', box.checked);
          syncAccept();
        };
        syncAccept();
      } catch (err) {
        listEl.innerHTML = '';
        if (msgEl) {
          msgEl.textContent = err.message || 'Could not load task checkpoints';
          msgEl.hidden = false;
        }
        submitBtn.disabled = true;
      }
    }

    function closeTaskCpModal() {
      const modal = document.getElementById('taskCpModal');
      if (modal) modal.hidden = true;
      pendingAccept = null;
      taskCpModalMode = 'assign';
    }
    document.getElementById('closeTaskCpModal')?.addEventListener('click', closeTaskCpModal);
    document.getElementById('cancelTaskCpModal')?.addEventListener('click', closeTaskCpModal);
    document.getElementById('submitTaskCpModal')?.addEventListener('click', async () => {
      const msgEl = document.getElementById('taskCpModalMsg');
      const assignBtn = document.getElementById('submitTaskCpModal');
      const boxes = [...document.querySelectorAll('#taskCpModalList input[type=checkbox][data-cp-index]')];
      if (taskCpModalMode === 'accept') {
        const pending = pendingAccept;
        if (!pending) return;
        if (boxes.some((box) => !box.checked)) {
          if (msgEl) { msgEl.textContent = 'Tick every checkpoint to accept this task.'; msgEl.hidden = false; }
          return;
        }
        if (assignBtn) assignBtn.disabled = true;
        try {
          let workDurationMinutes;
          if (isDeliverableTask(pending.task)) {
            workDurationMinutes = await askDeliverableWorkDuration();
            if (workDurationMinutes == null) {
              if (assignBtn) assignBtn.disabled = false;
              return;
            }
          }
          if (boxes.length) {
            await api(`/tasks/${pending.task.id}/checkpoints/submit`, {
              method: 'POST',
              body: { checkpoint_ids: boxes.map((box) => box.dataset.cpId) },
            });
          }
          closeTaskCpModal();
          await updateStatus(
            pending.task.id,
            'In Progress',
            undefined,
            workDurationMinutes == null ? {} : { work_duration_minutes: workDurationMinutes }
          );
        } catch (err) {
          if (msgEl) { msgEl.textContent = err.message || 'Could not accept task'; msgEl.hidden = false; }
          if (assignBtn) assignBtn.disabled = false;
        }
        return;
      }
      const labels = [...document.querySelectorAll('#taskCpModalList .checkpoint-item > span')].map((el) => el.textContent.trim()).filter(Boolean);
      if (boxes.length && !boxes.every((b) => b.checked)) {
        if (msgEl) { msgEl.textContent = 'Tick every checkpoint to assign this task.'; msgEl.hidden = false; }
        return;
      }
      if (assignBtn) assignBtn.disabled = true;
      try {
        await actuallyAssignTask(labels);
        closeTaskCpModal();
      } catch (err) {
        if (msgEl) { msgEl.textContent = err.message || 'Could not assign task'; msgEl.hidden = false; }
        if (assignBtn) assignBtn.disabled = false;
      }
    });

    // ─── Send for verification ───────────────────────────────────────────────────
    async function openVerifyModal(taskId) {
      state.pendingTaskId = taskId;
      hideFormMsg(els.verifyFormMsg);
      els.verifyPerson.innerHTML = '<option value="">Loading…</option>';
      if (els.verifyFiles) els.verifyFiles.value = '';
      if (els.verifyModal) els.verifyModal.hidden = false;
      try {
        const verifiers = await api('/master/verifiers');
        fillSelect(els.verifyPerson, verifiers, { placeholder: 'Select a verifier', labelKey: 'full_name' });
      } catch (err) { showFormMsg(els.verifyFormMsg, err.message); }
    }
    els.closeVerifyModal?.addEventListener('click', () => { if (els.verifyModal) els.verifyModal.hidden = true; });
    els.cancelVerifyModal?.addEventListener('click', () => { if (els.verifyModal) els.verifyModal.hidden = true; });
    els.verifyForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideFormMsg(els.verifyFormMsg);
      try {
        // The checklist is filled in here, when the task is sent for verification.
        // The send dialog steps aside while the checklist is open, and returns if the checklist is closed.
        if (els.verifyModal) els.verifyModal.hidden = true;
        const answers = await requestChecklist({ taskId: state.pendingTaskId });
        if (!answers) {
          if (els.verifyModal) els.verifyModal.hidden = false;
          return;
        }
        const formData = new FormData();
        formData.append('verifier_id', els.verifyPerson.value);
        formData.append('checklist', JSON.stringify(answers.checklist));
        const files = els.verifyFiles ? [...els.verifyFiles.files].slice(0, 3) : [];
        files.forEach((f) => formData.append('verification_files', f));
        const sent = await api(`/tasks/${state.pendingTaskId}/send-for-verification`, {
          method: 'PATCH', body: formData, isForm: true
        });
        const wa = sent?._whatsapp;
        const parts = (wa?.recipients || []).map((r) => {
          if (r.ok) return `${r.label} ✓`;
          if (r.reason === 'shared_placeholder_number') {
            return `${r.label} ✗ (WhatsApp number shared/default — update in Employees)`;
          }
          return `${r.label} ✗${r.reason ? ` (${r.reason})` : ''}`;
        });
        const summary = parts.join(' · ') || wa?.to || '—';
        if (wa?.ok) {
          showToast(`Sent for verification ✅ WhatsApp → ${summary}`, 'success');
        } else {
          showToast(
            `Task sent, but verifier WhatsApp issue → ${summary}`,
            'error'
          );
        }
        // Christmas celebration popup
        if (typeof window.__showXmasVerifyPopup === 'function') window.__showXmasVerifyPopup();
        // New Year celebration popup (Jan 1 only)
        if (typeof window.__showNewYearVerifyPopup === 'function') window.__showNewYearVerifyPopup();
        if (els.verifyModal) els.verifyModal.hidden = true;
        reloadCurrentTaskView();
      } catch (err) {
        if (els.verifyModal) els.verifyModal.hidden = false;
        showFormMsg(els.verifyFormMsg, err.message);
      }
    });

    // ─── Verifier two-step flow: Start → Verify OR Send for Correction ───────────
    // Called when verifier clicks "Start Verification" on a card/row.
    // We toggle the card's action area to show the two choice buttons.
    function canForwardVerification(task) {
      const vid = task?.verifier?.id || task?.verifier_id || null;
      return state.user?.role === 'admin' || (!!vid && state.user?.id === vid);
    }

    function makeForwardVerificationBtn(task) {
      if (!canForwardVerification(task)) return null;
      const btn = makeIconActionBtn('action-forward', 'Send to another', VERIFY_ICON_SEND, () => openForwardVerificationModal(task));
      btn.title = 'Send this task to a different verifier';
      return btn;
    }

    function appendForwardVerificationBtn(actionsEl, task) {
      const btn = makeForwardVerificationBtn(task);
      if (btn) actionsEl.appendChild(btn);
    }

    function appendUpdationVerificationBtn(actionsEl, task) {
      if (task.updation_allowed === false) return;
      const icon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4l11-11a2.8 2.8 0 0 0-4-4L4 16v4zM13.5 6.5l4 4M12 20h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      const btn = makeIconActionBtn('action-updation', 'Updation', icon, () => openUpdationModal(task));
      btn.title = 'Request task updation';
      actionsEl.appendChild(btn);
    }

    function buildVerificationActionMenu(task) {
      const wrap = document.createElement('div');
      wrap.className = 'card-menu verification-action-menu';

      const menuBtn = document.createElement('button');
      menuBtn.type = 'button';
      menuBtn.className = 'card-menu-btn';
      menuBtn.setAttribute('aria-label', 'Verification actions');
      menuBtn.setAttribute('aria-haspopup', 'menu');
      menuBtn.setAttribute('aria-expanded', 'false');
      menuBtn.title = 'Verification actions';
      menuBtn.textContent = '⋮';

      const menuList = document.createElement('div');
      menuList.className = 'card-menu-list verification-action-menu-list';
      menuList.hidden = true;
      menuList.setAttribute('role', 'menu');

      const items = [
        {
          label: 'Verify task',
          className: 'verification-menu-verify',
          icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>',
          onClick: async () => {
            const review = await openVerifyRatingModal({
              description: task.description,
              assignee: task.assigned_to_user?.full_name,
              project: task.project?.name,
            });
            if (review) verifyApprove(task.id, review);
          },
        },
        {
          label: 'Correction',
          className: 'verification-menu-correction',
          icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
          onClick: () => openCorrectionModal(task),
        },
      ];
      items.forEach(({ label, className, icon, onClick }) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = `card-menu-item ${className}`;
        item.setAttribute('role', 'menuitem');
        item.innerHTML = `${icon}<span>${label}</span>`;
        item.addEventListener('click', () => {
          menuList.hidden = true;
          menuBtn.setAttribute('aria-expanded', 'false');
          onClick();
        });
        menuList.appendChild(item);
      });

      menuBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        document.querySelectorAll('.card-menu-list').forEach((list) => {
          if (list !== menuList) {
            list.hidden = true;
            list.closest('.card-menu')?.querySelector('.card-menu-btn')?.setAttribute('aria-expanded', 'false');
          }
        });
        const willShow = menuList.hidden;
        menuList.hidden = !willShow;
        menuBtn.setAttribute('aria-expanded', String(willShow));
        if (willShow) positionCardMenu(menuBtn, menuList);
      });

      wrap.append(menuBtn, menuList);
      return wrap;
    }

    async function openForwardVerificationModal(task) {
      state.pendingTaskId = task?.id || null;
      state.pendingForwardFromId = task?.verifier?.id || task?.verifier_id || null;
      if (els.forwardVerifyFormMsg) els.forwardVerifyFormMsg.hidden = true;
      if (els.forwardVerifyHint) {
        const who = task?.verifier?.full_name || 'the current verifier';
        els.forwardVerifyHint.textContent = `This leaves ${who}. The person you pick will verify it.`;
      }
      if (els.forwardVerifyPerson) els.forwardVerifyPerson.innerHTML = '<option value="">Loading…</option>';
      if (els.forwardVerifyModal) els.forwardVerifyModal.hidden = false;
      try {
        const verifiers = await api('/master/verifiers');
        const choices = (verifiers || []).filter((v) => v.id && v.id !== state.pendingForwardFromId);
        fillSelect(els.forwardVerifyPerson, choices, { placeholder: 'Select a verifier', labelKey: 'full_name' });
        if (!choices.length && els.forwardVerifyFormMsg) {
          els.forwardVerifyFormMsg.textContent = 'No other verifier is available';
          els.forwardVerifyFormMsg.hidden = false;
        }
      } catch (err) {
        if (els.forwardVerifyFormMsg) {
          els.forwardVerifyFormMsg.textContent = err.message;
          els.forwardVerifyFormMsg.hidden = false;
        }
      }
    }

      function closeForwardVerificationModal() {
      if (els.forwardVerifyModal) els.forwardVerifyModal.hidden = true;
    }

    els.closeForwardVerifyModal?.addEventListener('click', closeForwardVerificationModal);
    els.cancelForwardVerifyModal?.addEventListener('click', closeForwardVerificationModal);
    els.forwardVerifyForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (els.forwardVerifyFormMsg) els.forwardVerifyFormMsg.hidden = true;
      const verifierId = els.forwardVerifyPerson?.value || '';
      if (!state.pendingTaskId || !verifierId) {
        if (els.forwardVerifyFormMsg) {
          els.forwardVerifyFormMsg.textContent = 'Please choose who should verify this task';
          els.forwardVerifyFormMsg.hidden = false;
        }
        return;
      }
      try {
        const sent = await api(`/tasks/${state.pendingTaskId}/forward-verification`, {
          method: 'PATCH',
          body: { verifier_id: verifierId },
        });
        const who = els.forwardVerifyPerson?.selectedOptions?.[0]?.textContent || 'the new verifier';
        if (sent?._whatsapp?.ok) {
          showToast(`Sent for verification to ${who} ✅`, 'success');
        } else {
          showToast(`Sent to ${who}. WhatsApp was not delivered.`, 'success');
        }
        closeForwardVerificationModal();
        loadVerifications({ quiet: true });
        refreshNavBadges();
      } catch (err) {
        if (els.forwardVerifyFormMsg) {
          els.forwardVerifyFormMsg.textContent = err.message;
          els.forwardVerifyFormMsg.hidden = false;
        } else {
          showToast(err.message, 'error');
        }
      }
    });

    function startVerificationInline(task, actionsEl) {
      actionsEl.innerHTML = '';
      actionsEl.appendChild(buildVerificationActionMenu(task));
      appendForwardVerificationBtn(actionsEl, task);
      appendUpdationVerificationBtn(actionsEl, task);
    }

    async function verifyApprove(taskId, review) {
      try {
        const res = await api(`/tasks/${taskId}/verify`, { method: 'PATCH', body: review || { approved: true } });
        showToast('Task verified & rated ✅', 'success');
        if (typeof window.__showXmasVerifiedPopup === 'function') window.__showXmasVerifiedPopup();
        // New Year celebration popup (Jan 1 only)
        if (typeof window.__showNewYearVerifiedPopup === 'function') window.__showNewYearVerifiedPopup();
        if (review?.send_whatsapp) {
          if (res?._feedbackWhatsapp?.ok) showToast('Feedback sent to employee on WhatsApp 📲', 'success');
          else {
            const reason = res?._feedbackWhatsapp?.error || res?._feedbackWhatsapp?.reason;
            showToast(reason ? `Verified; WhatsApp failed: ${reason}` : 'Verified. WhatsApp feedback was not delivered.', 'error');
          }
        }

        loadVerifications({ quiet: true });
      } catch (err) { showToast(err.message, 'error'); }
    }

    // ─── Correction Modal (verifier sends correction note + optional voice) ────────
    let corrVoiceBlob = null;
    let corrMediaRecorder = null;

    function openCorrectionModal(taskOrId) {
      const task = taskOrId && typeof taskOrId === 'object' ? taskOrId : { id: taskOrId };
      state.pendingTaskId = task.id;
      state.correctionTask = task;
      if (els.correctionNote) els.correctionNote.value = '';
      if (els.correctionFormMsg) els.correctionFormMsg.hidden = true;
      const extraWork = document.getElementById('correction-extra-work');
      if (extraWork) extraWork.value = '';
      const changeTarget = document.getElementById('correction-change-target');
      if (changeTarget) changeTarget.checked = false;
      const newDue = document.getElementById('correction-new-due');
      if (newDue) newDue.value = '';
      const newDueWrap = document.getElementById('correctionNewDueWrap');
      if (newDueWrap) newDueWrap.hidden = true;
      const timerLabel = document.getElementById('correctionTimeAfterExtra');
      if (timerLabel) timerLabel.textContent = 'Calculating…';
      const timeAtSubmission = document.getElementById('correctionTimeAtSubmission');
      if (timeAtSubmission) timeAtSubmission.textContent = 'Calculating…';
      const targetStatus = document.getElementById('correctionTargetStatus');
      if (targetStatus) {
        targetStatus.textContent = 'Calculating…';
        targetStatus.style.color = '';
      }
      if (els.corrVoicePlayback) {
        els.corrVoicePlayback.hidden = true;
        els.corrVoicePlayback.src = '';
      }
      if (els.corrRecordStatus) els.corrRecordStatus.textContent = '';
      if (els.corrStartRecord) els.corrStartRecord.disabled = false;
      if (els.corrStopRecord) els.corrStopRecord.disabled = true;
      corrVoiceBlob = null;
      refreshCorrectionPreview();
      if (els.correctionModal) els.correctionModal.hidden = false;
    }

    els.closeCorrectionModal?.addEventListener('click', stopCorrectionRecordingAndClose);
    els.cancelCorrectionModal?.addEventListener('click', stopCorrectionRecordingAndClose);
    document.getElementById('correction-extra-work')?.addEventListener('input', refreshCorrectionPreview);
    document.getElementById('correction-new-due')?.addEventListener('input', refreshCorrectionPreview);
    document.getElementById('correction-change-target')?.addEventListener('change', (e) => {
      const wrap = document.getElementById('correctionNewDueWrap');
      const newDue = document.getElementById('correction-new-due');
      const enabled = e.currentTarget.checked;
      if (wrap) wrap.hidden = !enabled;
      if (!enabled && newDue) newDue.value = '';
      refreshCorrectionPreview();
    });
    document.getElementById('updation-extra-work')?.addEventListener('input', refreshUpdationPreview);
    function stopCorrectionRecordingAndClose() {
      if (corrMediaRecorder && corrMediaRecorder.state !== 'inactive') corrMediaRecorder.stop();
      const modal = els.correctionModal || document.getElementById('correctionModal');
      if (modal) modal.hidden = true;
    }

    // Voice recording for correction modal
    els.corrStartRecord?.addEventListener('click', async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const chunks = [];
        corrMediaRecorder = new MediaRecorder(stream);
        corrMediaRecorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
        corrMediaRecorder.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          corrVoiceBlob = new Blob(chunks, { type: 'audio/webm' });
          const url = URL.createObjectURL(corrVoiceBlob);
          if (els.corrVoicePlayback) {
            els.corrVoicePlayback.src = url;
            els.corrVoicePlayback.hidden = false;
          }
          if (els.corrRecordStatus) els.corrRecordStatus.textContent = '✅ Recording saved';
          if (els.corrStartRecord) els.corrStartRecord.disabled = false;
          if (els.corrStopRecord) els.corrStopRecord.disabled = true;
        };
        corrMediaRecorder.start();
        if (els.corrStartRecord) els.corrStartRecord.disabled = true;
        if (els.corrStopRecord) els.corrStopRecord.disabled = false;
        if (els.corrRecordStatus) els.corrRecordStatus.textContent = '🔴 Recording…';
        if (els.corrVoicePlayback) els.corrVoicePlayback.hidden = true;
      } catch (err) {
        if (els.corrRecordStatus) els.corrRecordStatus.textContent = '❌ Microphone access denied';
      }
    });
    els.corrStopRecord?.addEventListener('click', () => {
      if (corrMediaRecorder && corrMediaRecorder.state !== 'inactive') corrMediaRecorder.stop();
    });

    els.correctionForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = els.correctionFormMsg || document.getElementById('correctionFormMsg');
      if (msg) msg.hidden = true;
      const note = (els.correctionNote?.value || '').trim();
      if (!note) {
        if (msg) {
          msg.textContent = 'Please write a correction note before sending';
          msg.hidden = false;
        } else {
          showToast('Please write a correction note before sending', 'error');
        }
        return;
      }
      const changeTarget = document.getElementById('correction-change-target')?.checked;
      const newDue = document.getElementById('correction-new-due')?.value || '';
      if (changeTarget && !newDue) {
        if (msg) {
          msg.textContent = 'Choose a new target date or uncheck Change target date.';
          msg.hidden = false;
        }
        return;
      }
      try {
        const formData = new FormData();
        formData.append('note', note);
        const extraWorkHours = document.getElementById('correction-extra-work')?.value || '0';
        formData.append('extra_work_hours', extraWorkHours);
        if (changeTarget && newDue) formData.append('new_target_date', newDue);
        if (corrVoiceBlob) {
          formData.append('correction_voice', corrVoiceBlob, 'correction_voice.webm');
        }
        await api(`/tasks/${state.pendingTaskId}/send-correction`, {
          method: 'PATCH', body: formData, isForm: true
        });
        showToast('Correction sent ✅', 'success');
        const modal = els.correctionModal || document.getElementById('correctionModal');
        if (modal) modal.hidden = true;
        loadVerifications({ quiet: true });
      } catch (err) {
        if (msg) {
          msg.textContent = err.message;
          msg.hidden = false;
        } else {
          showToast(err.message, 'error');
        }
      }
    });

    const _startVerifyBusy = new Set();

    function showBusyOverlay(msg) {
      let el = document.getElementById('tfBusyOverlay');
      if (!el) {
        el = document.createElement('div');
        el.id = 'tfBusyOverlay';
        el.className = 'tf-busy-overlay';
        el.innerHTML = '<div class="tf-busy-card"><div class="tf-busy-spinner"></div><span class="tf-busy-msg"></span></div>';
        (document.getElementById('appScreen') || document.body).appendChild(el);
      }
      const msgEl = el.querySelector('.tf-busy-msg');
      if (msgEl) msgEl.textContent = msg || 'Loading…';
      el.hidden = false;
    }

    function hideBusyOverlay() {
      const el = document.getElementById('tfBusyOverlay');
      if (el) el.hidden = true;
    }

    function verificationHasStarted(task) {
      return !!(task?.verification_started_at || task?.verification_started_by);
    }

    async function startVerification(taskId, verificationHours) {
      return api(`/tasks/${taskId}/start-verification`, {
        method: 'PATCH',
        body: { verification_hours: verificationHours },
      });
    }

    /** Popup asking how many hours the verification will take. Resolves to the hours, or null if cancelled. */
    function askVerificationHours() {
      return new Promise((resolve) => {
        const wrap = document.createElement('div');
        wrap.className = 'modal-backdrop';
        wrap.innerHTML = `
          <div class="modal" role="dialog" aria-modal="true" aria-label="Verification time">
            <div class="modal-header">
              <h3>Start verification</h3>
              <button type="button" class="modal-close" aria-label="Close">&times;</button>
            </div>
            <form class="modal-body">
              <p>How many hours will this verification take? Verification becomes overdue once this time is over.</p>
              <div class="field">
                <label for="verifyHoursInput">Hours required <span class="req">*</span></label>
                <input id="verifyHoursInput" type="number" min="0.5" max="24" step="any" required />
              </div>
              <p class="form-error" hidden></p>
              <div class="modal-actions">
                <button type="button" class="ghost-btn-text" data-act="cancel">Cancel</button>
                <button type="submit" class="primary-btn primary-btn-inline">Start verification</button>
              </div>
            </form>
          </div>`;
        const close = (value) => {
          wrap.remove();
          resolve(value);
        };
        const input = wrap.querySelector('#verifyHoursInput');
        const msg = wrap.querySelector('.form-error');
        wrap.querySelector('.modal-close').addEventListener('click', () => close(null));
        wrap.querySelector('[data-act="cancel"]').addEventListener('click', () => close(null));
        wrap.querySelector('form').addEventListener('submit', (e) => {
          e.preventDefault();
          const hours = Number(input.value);
          if (!Number.isFinite(hours) || hours <= 0 || hours > 24) {
            msg.textContent = 'Enter how many hours the verification will take (more than 0, up to 24)';
            msg.hidden = false;
            return;
          }
          close(hours);
        });
        document.body.appendChild(wrap);
        input.focus();
      });
    }

    async function clickStartVerification(task, actionsEl, btn) {
      const id = task?.id;
      if (!id || _startVerifyBusy.has(id) || verificationHasStarted(task)) return;
      await startVerificationWithHours(task, actionsEl, btn);
    }

    async function startVerificationWithHours(task, actionsEl, btn) {
      const id = task?.id;
      if (!id || _startVerifyBusy.has(id) || verificationHasStarted(task)) return;
      const verificationHours = await askVerificationHours();
      if (verificationHours == null) return;
      _startVerifyBusy.add(id);
      if (btn) {
        btn.disabled = true;
        btn.setAttribute('aria-busy', 'true');
        btn.style.pointerEvents = 'none';
        btn.innerHTML = `${VERIFY_ICON_START}<span>Starting…</span>`;
      }
      showBusyOverlay('Starting verification…');
      try {
        const updated = await startVerification(id, verificationHours);
        const next = {
          ...task,
          ...(updated || {}),
          verification_started_at: updated?.verification_started_at || new Date().toISOString(),
          verification_started_by: updated?.verification_started_by || state.user?.id,
        };
        startVerificationInline(next, actionsEl);
        if (Number(updated?.verification_allowed_hours) === verificationHours) {
          showToast('Verification started', 'success');
        } else {
          // Server answered without saving the hours — its backend code is out of date
          showToast(`Verification started, but ${verificationHours}h was not saved. Restart/redeploy the backend.`, 'error');
        }
        await loadVerifications({ quiet: true });
      } catch (err) {
        if (btn) {
          btn.disabled = false;
          btn.removeAttribute('aria-busy');
          btn.style.pointerEvents = '';
          fillStartVerificationBtn(btn);
        }
        showToast(err.message, 'error');
      } finally {
        _startVerifyBusy.delete(id);
        hideBusyOverlay();
      }
    }

    async function loadVerifications(opts = {}) {
      if (!opts.quiet) {
        if (els.verificationsTableBody) {
          els.verificationsTableBody.innerHTML = `<tr><td colspan="10" class="empty-state">Loading…</td></tr>`;
        }
        if (els.verificationsList) {
          els.verificationsList.innerHTML = '<div class="empty-state">Loading…</div>';
        }
      }
      try {
        const tasks = await api('/tasks/verifications');
        myVerificationTimerCache = Array.isArray(tasks) ? tasks : [];
        renderVerificationsTable(els.verificationsTableBody, myVerificationTimerCache);
        renderTaskList(els.verificationsList, myVerificationTimerCache, { showAssignee: true, allowActions: false, verificationMode: true });
      } catch (err) { showToast(err.message, 'error'); }
    }

    // ─── Reschedule requests ────────────────────────────────────────────────────
    // Admin inbox + history: Pending / Approved / Rejected stay visible.
    // Admin direct Reschedule updates the date immediately (no request row).
    async function loadRescheduleRequests({ quiet = false } = {}) {
      const wrap = document.getElementById('reschedRequestsList');
      const sub = document.getElementById('reschedViewSub');
      const filterEl = document.getElementById('resched-filter-status');
      const filtersCard = document.getElementById('reschedFiltersCard');
      const isAdmin = state.user.role === 'admin';
      if (!isAdmin) {
        if (filtersCard) filtersCard.hidden = true;
        if (sub) sub.textContent = 'Only admins review reschedule requests.';
        if (wrap) wrap.innerHTML = '<div class="empty-state">Reschedule requests are handled by admin.</div>';
        const tbody = document.getElementById('reschedRequestsTableBody');
        if (tbody) tbody.innerHTML = `<tr><td colspan="11" class="empty-state">Reschedule requests are handled by admin.</td></tr>`;
        return;
      }
      if (filtersCard) filtersCard.hidden = false;
      if (sub) {
        sub.textContent = "Employees' date-change requests — Pending need action; Approved / Rejected stay here for history. Admin direct reschedule updates immediately (no request row).";
      }
      const tbody = document.getElementById('reschedRequestsTableBody');
      if (!quiet) {
        if (wrap) wrap.innerHTML = '<div class="empty-state">Loading…</div>';
        if (tbody) tbody.innerHTML = `<tr><td colspan="11" class="empty-state">Loading…</td></tr>`;
      }
      try {
        const st = filterEl?.value ?? 'Pending';
        const qs = st ? `?status=${encodeURIComponent(st)}` : '';
        const tasks = await api(`/tasks/reschedule-requests${qs}`);
        const list = Array.isArray(tasks) ? tasks : [];
        const emptyMsg = st === 'Pending'
          ? 'No reschedule requests pending'
          : st === 'Approved'
            ? 'No approved reschedule requests'
            : st === 'Rejected'
              ? 'No rejected reschedule requests'
              : 'No reschedule requests';
        renderRescheduleRequests(wrap, list, true, emptyMsg);
        if (tbody) renderRescheduleRequestsTable(tbody, list, true, emptyMsg);
      } catch (err) { showToast(err.message, 'error'); }
    }

    __tfReadyFns.push(() => {
      document.getElementById('resched-filter-status')?.addEventListener('change', () => {
        if (state.activeView === 'reschedule-requests') loadRescheduleRequests();
      });
    });

    // Desktop table view — was previously missing, so the desktop table stayed
    // empty forever even though the nav badge and the mobile card list both had
    // the right count/data.
    function getRescheduleHistory(task) {
      const dates = (Array.isArray(task.task_events) ? task.task_events : [])
        .filter((event) => event && ['rescheduled_by_admin', 'reschedule_approved'].includes(event.action))
        .map((event) => event.to_target_date)
        .filter((date) => typeof date === 'string' && date.trim())
        .map((date) => date.slice(0, 10));
      const count = Math.max(Number(task.reschedule_count) || 0, dates.length);
      if (!dates.length && count > 0) {
        const latestDate = task.reschedule_approved_target_date || task.target_date;
        if (latestDate) dates.push(String(latestDate).slice(0, 10));
      }
      return { count, dates };
    }

    function renderRescheduleRequestsTable(tbody, tasks, isAdmin, emptyMsg) {
      if (!tasks || tasks.length === 0) {
        tbody.innerHTML = `<tr><td colspan="11" class="empty-state">${tfIcon('calendar')}${emptyMsg || (isAdmin ? 'No reschedule requests pending' : 'You have no reschedule requests')}</td></tr>`;
        return;
      }
      tbody.innerHTML = '';
      tasks.forEach((task, index) => {
        const tr = document.createElement('tr');

        const tdSr = document.createElement('td');
        tdSr.innerHTML = `<span class="sr-number">${index + 1}</span>`;

        const tdEmployee = document.createElement('td');
        tdEmployee.innerHTML = `<strong class="resched-employee-name">${escapeHtml(task.assigned_to_user?.full_name ?? '—')}</strong>`;

        const tdTask = document.createElement('td');
        tdTask.className = 'resched-task-cell';
        tdTask.textContent = task.description ?? '—';

        const tdRescheduleHistory = document.createElement('td');
        tdRescheduleHistory.className = 'resched-history-cell';
        const history = getRescheduleHistory(task);
        const historyCount = document.createElement('strong');
        historyCount.className = 'resched-history-count';
        historyCount.innerHTML = `${tfIcon('repeat')}<span>${history.count
          ? `Rescheduled ${history.count} ${history.count === 1 ? 'time' : 'times'}`
          : 'Never rescheduled'}</span>`;
        tdRescheduleHistory.appendChild(historyCount);
        if (history.dates.length) {
          const historyDates = document.createElement('div');
          historyDates.className = 'resched-history-dates';
          historyDates.textContent = history.dates.map((date) => fmtDateOnly(date)).join(' · ');
          tdRescheduleHistory.appendChild(historyDates);
        }

        // Current date = when the reschedule request was sent; Requested date = the date the task is moved to
        const tdCurrentDate = document.createElement('td');
        tdCurrentDate.innerHTML = `<span class="resched-table-value">${tfIcon('clock')}<span>${escapeHtml(fmtDate(task.reschedule_requested_at))}</span></span>`;

        const tdRequestedDate = document.createElement('td');
        tdRequestedDate.innerHTML = `<span class="resched-table-value">${tfIcon('calendar')}<span>${escapeHtml(fmtDateOnly(task.reschedule_requested_date))}</span></span>`;

        const tdAdditionalHours = document.createElement('td');
        const additionalHours = task.reschedule_requested_additional_hours;
        const additionalHoursLabel = additionalHours == null || additionalHours === ''
          ? 'Not saved'
          : fmtHrsLabel(additionalHours);
        tdAdditionalHours.innerHTML = `<span class="resched-table-value">${tfIcon('clock')}<span>${escapeHtml(additionalHoursLabel)}</span></span>`;

        const tdReason = document.createElement('td');
        tdReason.textContent = task.reschedule_reason || '—';

        const tdStatus = document.createElement('td');
        const statusPill = task.reschedule_status === 'Pending' ? 'pill-Pending'
          : task.reschedule_status === 'Approved' ? 'pill-Completed'
            : 'pill-Rejected';
        const statusIcon = task.reschedule_status === 'Pending' ? 'clock'
          : task.reschedule_status === 'Approved' ? 'done'
            : 'close';
        tdStatus.innerHTML = `<span class="pill ${statusPill}">${tfIcon(statusIcon)}${escapeHtml(task.reschedule_status)}</span>`;

        const tdDecidedBy = document.createElement('td');
        if (task.reschedule_status !== 'Pending' && task.reschedule_decided_by_user) {
          tdDecidedBy.innerHTML = `<span class="resched-table-value">${tfIcon('users')}<span>${escapeHtml(task.reschedule_decided_by_user.full_name)} · ${escapeHtml(fmtDate(task.reschedule_decided_at))}</span></span>`;
        } else {
          tdDecidedBy.textContent = '—';
        }

        const tdActions = document.createElement('td');
        tdActions.className = 'resched-requests-actions';
        if (isAdmin && task.reschedule_status === 'Pending') {
          const actionGroup = document.createElement('div');
          actionGroup.className = 'resched-action-group';
          actionGroup.appendChild(makeIconActionBtn('action-complete resched-approve-btn', 'Approve', tfIcon('done'), () => decideRescheduleRequest(task.id, 'approve', task)));
          actionGroup.appendChild(makeIconActionBtn('action-reject resched-reject-btn', 'Reject', tfIcon('close'), () => decideRescheduleRequest(task.id, 'reject', task)));
          tdActions.appendChild(actionGroup);
        } else {
          tdActions.textContent = '—';
        }

        tr.append(tdSr, tdEmployee, tdTask, tdRescheduleHistory, tdCurrentDate, tdRequestedDate, tdAdditionalHours, tdReason, tdStatus, tdDecidedBy, tdActions);
        tbody.appendChild(tr);
      });
    }

    function renderRescheduleRequests(wrap, tasks, isAdmin, emptyMsg) {
      if (!tasks.length) {
        wrap.innerHTML = `<div class="empty-state">${tfIcon('calendar')}${emptyMsg || (isAdmin ? 'No reschedule requests pending' : 'You have no reschedule requests')}</div>`;
        return;
      }
      wrap.innerHTML = '';
      tasks.forEach((task) => {
        const card = document.createElement('div');
        card.className = 'task-card';
        const statusPill = task.reschedule_status === 'Pending' ? 'pill-Pending'
          : task.reschedule_status === 'Approved' ? 'pill-Completed'
            : 'pill-Rejected';
        const history = getRescheduleHistory(task);
        const historyLabel = history.count
          ? `Rescheduled ${history.count} ${history.count === 1 ? 'time' : 'times'}`
          : 'Never rescheduled';
        const historyDates = history.dates.map((date) => fmtDateOnly(date)).join(' · ');
        card.innerHTML = `
          <div class="task-card-header">
            <span class="pill ${statusPill}">${escapeHtml(task.reschedule_status)}</span>
            <span style="font-size:12px;color:#888">${escapeHtml(task.project?.name ?? '')}</span>
          </div>
          <div class="task-card-body">
            ${isAdmin ? `<div class="task-detail-line"><span class="task-detail-label">Employee:</span> ${escapeHtml(task.assigned_to_user?.full_name ?? '—')}</div>` : ''}
            <div class="task-detail-line"><strong>${escapeHtml(task.description ?? '')}</strong></div>
            <div class="task-detail-line resched-card-detail">${tfIcon('repeat')}<span><span class="task-detail-label">Reschedule history:</span> ${escapeHtml(historyLabel)}${historyDates ? ` · ${escapeHtml(historyDates)}` : ''}</span></div>
            <div class="task-detail-line resched-card-detail">${tfIcon('clock')}<span><span class="task-detail-label">Current date:</span> ${escapeHtml(fmtDate(task.reschedule_requested_at))}</span></div>
            <div class="task-detail-line resched-card-detail">${tfIcon('calendar')}<span><span class="task-detail-label">Requested date:</span> ${escapeHtml(fmtDateOnly(task.reschedule_requested_date))}</span></div>
            <div class="task-detail-line resched-card-detail">${tfIcon('clock')}<span><span class="task-detail-label">Additional hours:</span> ${task.reschedule_requested_additional_hours == null || task.reschedule_requested_additional_hours === '' ? 'Not saved' : escapeHtml(fmtHrsLabel(task.reschedule_requested_additional_hours))}</span></div>
            ${task.reschedule_reason ? `<div class="task-detail-line"><span class="task-detail-label">Reason:</span> ${escapeHtml(task.reschedule_reason)}</div>` : ''}
            ${task.reschedule_status !== 'Pending' && task.reschedule_decided_by_user ? `<div class="task-detail-line"><span class="task-detail-label">Decided by:</span> ${escapeHtml(task.reschedule_decided_by_user.full_name)} · ${escapeHtml(fmtDate(task.reschedule_decided_at))}</div>` : ''}
          </div>
          ${isAdmin && task.reschedule_status === 'Pending' ? `
          <div class="task-card-actions">
            <button class="action-btn action-complete resched-action-btn resched-approve-btn">${tfIcon('done')}<span>Approve</span></button>
            <button class="action-btn action-reject resched-action-btn resched-reject-btn">${tfIcon('close')}<span>Reject</span></button>
          </div>` : ''}
        `;
        if (isAdmin && task.reschedule_status === 'Pending') {
          card.querySelector('.resched-approve-btn').addEventListener('click', () => decideRescheduleRequest(task.id, 'approve', task));
          card.querySelector('.resched-reject-btn').addEventListener('click', () => decideRescheduleRequest(task.id, 'reject', task));
        }
        wrap.appendChild(card);
      });
    }

    async function decideRescheduleRequest(taskId, decision, taskHint) {
      if (decision === 'reject') {
        const reason = prompt('Reason for rejecting this reschedule request (optional):') || '';
        try {
          await api(`/tasks/${taskId}/reschedule-request/reject`, {
            method: 'PATCH', body: { reason }
          });
          showToast('Reschedule rejected', 'success');
          loadRescheduleRequests({ quiet: true });
          refreshNavBadges();
        } catch (err) { showToast(err.message, 'error'); }
        return;
      }
      // Always open hours + date popup — never silent-approve.
      try {
        await openReschedApproveModal(taskHint || { id: taskId });
      } catch (err) {
        console.error('[reschedApprove]', err);
        showToast(err.message || 'Could not open approve popup', 'error');
      }
    }

    let _reschedApproveTask = null;

    function reschedHoursSummary(task) {
      try {
        const assigned = assignedHoursOf(task);
        const assignedN = Number(assigned) || 0;
        if (!task?.accepted_at) {
          return { assigned, done: 0, remaining: assignedN };
        }
        if (isTaskOnHold(task)) {
          const leaveHold = activeLeaveTaskHold(task);
          const remaining = Math.max(
            0,
            Number(
              leaveHold?.remaining_hours
              ?? (task.hold_remaining_hours != null ? task.hold_remaining_hours : assignedN)
            ) || 0
          );
          const done = Math.max(0, Math.round((assignedN - remaining) * 100) / 100);
          return { assigned, done, remaining };
        }
        // Office-hours worked since accept, minus recorded hold pauses
        let done = elapsedWorkingHoursBetween(task.accepted_at, new Date());
        const holdSec = Number(task.total_hold_seconds) || 0;
        if (holdSec > 0) done = Math.max(0, done - holdSec / 3600);
        done = Math.max(0, Math.round(done * 100) / 100);
        if (done > assignedN) done = assignedN;
        const remaining = Math.max(0, Math.round((assignedN - done) * 100) / 100);
        return { assigned, done, remaining };
      } catch (_) {
        return { assigned: null, done: null, remaining: null };
      }
    }

    function fmtHrsLabel(h) {
      if (h == null || Number.isNaN(Number(h))) return '—';
      const n = Number(h);
      if (n < 1) return `${Math.round(n * 60)}m`;
      const hrs = Math.floor(n);
      const mins = Math.round((n - hrs) * 60);
      return mins ? `${hrs}h ${mins}m` : `${hrs}h`;
    }

    function fmtRescheduleWorkBalance(hours) {
      if (hours == null || !Number.isFinite(Number(hours))) return 'Unavailable';
      const value = Number(hours);
      if (value < 0) return `Overdue by ${fmtHrsLabel(Math.abs(value))}`;
      if (value === 0) return 'No time remaining';
      return `${fmtHrsLabel(value)} remaining`;
    }

    function rescheduleWorkBalanceUnavailableReason(task) {
      if (!Object.prototype.hasOwnProperty.call(task, 'reschedule_remaining_hours_at_request')) {
        return 'Backend update required; restart or redeploy the API.';
      }
      const reasons = {
        missing_reschedule_request_timestamp: 'Request time is not recorded.',
        missing_work_deadline: 'Employee work deadline is not available.',
        invalid_task_timestamp: 'Task timestamps are invalid.',
      };
      return reasons[task.reschedule_work_time_reason] || 'Time balance is unavailable for this task.';
    }

    let _reschedulePreviewSeq = 0;

    async function refreshReschedulePreview() {
      const task = _reschedApproveTask;
      const finalEl = document.getElementById('reschedApproveFinalTarget');
      const infoEl = document.getElementById('reschedApproveHoursInfo');
      const statusEl = document.getElementById('reschedApproveTargetStatus');
      if (!task?.id || !finalEl) return;

      const extraHours = Math.max(0, Number(document.getElementById('reschedApproveExtraHours')?.value) || 0);
      const seq = ++_reschedulePreviewSeq;
      try {
        const customTarget = document.getElementById('reschedApproveChangeTarget')?.checked;
        const targetDate = customTarget
          ? document.getElementById('reschedApproveDate')?.value
          : task.reschedule_requested_date;
        const params = new URLSearchParams({ additional_hours: String(extraHours) });
        if (targetDate) params.set('target_date', targetDate);
        const preview = await api(
          `/tasks/${task.id}/reschedule-request/preview?${params.toString()}`
        );
        if (seq !== _reschedulePreviewSeq) return;
        const currentTarget = document.getElementById('reschedApproveCurrentTarget');
        if (currentTarget) {
          currentTarget.innerHTML = preview.target_date
            ? `<strong>${escapeHtml(fmtDate(preview.target_date))}</strong>`
            : 'No current target date.';
        }
        finalEl.textContent = `Projected employee due (new timer): ${fmtDate(preview.employee_work_due_at)}`;
        finalEl.style.color = preview.exceeds ? '#dc2626' : '';
        finalEl.style.fontWeight = preview.exceeds ? '700' : '';
        if (statusEl) {
          statusEl.textContent = !preview.target_date
            ? 'No current target date to compare.'
            : preview.exceeds
              ? 'Projected employee due exceeds the target date being checked. Choose a later date or approve with this understanding.'
              : 'Projected employee due is within the target date being checked.';
          statusEl.style.color = !preview.target_date ? '' : preview.exceeds ? '#dc2626' : '#15803d';
        }
        if (infoEl) {
          infoEl.textContent = `New timer after reschedule: ${preview.total_remaining_hours}h`;
        }
      } catch (err) {
        if (seq !== _reschedulePreviewSeq) return;
        finalEl.textContent = `Could not calculate employee due (${err.status ? `HTTP ${err.status}` : err.message || 'error'})`;
        finalEl.style.color = '#dc2626';
        finalEl.style.fontWeight = '';
        if (statusEl) {
          statusEl.textContent = 'Could not check the target date impact.';
          statusEl.style.color = '#dc2626';
        }
        if (infoEl) infoEl.textContent = 'Could not calculate the remaining hours.';
      }
    }

    function showReschedApproveModalEl(modal) {
      if (!modal) return;
      // Escape .tf-legacy-frame overflow so fixed overlay always covers the screen
      if (modal.parentElement !== document.body) {
        document.body.appendChild(modal);
      }
      modal.removeAttribute('hidden');
      modal.classList.add('is-open');
      modal.setAttribute('aria-hidden', 'false');
      modal.style.display = 'flex';
      modal.style.zIndex = '5000';
    }

    function hideReschedApproveModalEl(modal) {
      if (!modal) return;
      modal.classList.remove('is-open');
      modal.setAttribute('aria-hidden', 'true');
      modal.style.display = 'none';
      modal.setAttribute('hidden', '');
    }

    async function openReschedApproveModal(taskIn) {
      let task = taskIn || {};
      // Prefer list payload; optional enrich if hours missing (no dedicated GET /tasks/:id)
      if (task.id && task.hours_to_complete == null && task.original_hours_to_complete == null) {
        try {
          const list = await api('/tasks/reschedule-requests?status=Pending').catch(() => []);
          const hit = (Array.isArray(list) ? list : []).find((t) => String(t.id) === String(task.id));
          if (hit) task = { ...task, ...hit };
        } catch (_) { /* use hint */ }
      }
      _reschedApproveTask = task;
      const modal = document.getElementById('reschedApproveModal');
      if (!modal) {
        showToast('Approve popup missing — hard refresh (Ctrl+Shift+R) and try again', 'error');
        return;
      }
      const msg = document.getElementById('reschedApproveFormMsg');
      if (msg) { msg.style.display = 'none'; msg.textContent = ''; }
      const sum = reschedHoursSummary(task);
      const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
      set('reschedApproveTaskLabel', `${task.assigned_to_user?.full_name || 'Employee'} — ${task.description || 'Task'}`);
      set('reschedApproveAssigned', fmtHrsLabel(sum.assigned));
      set('reschedApproveDone', fmtHrsLabel(sum.done));
      set('reschedApproveRemaining', fmtHrsLabel(sum.remaining));
      set('reschedApproveAdditionalHours', task.reschedule_requested_additional_hours == null || task.reschedule_requested_additional_hours === ''
        ? 'Not saved'
        : fmtHrsLabel(task.reschedule_requested_additional_hours));
      const requestBalance = document.getElementById('reschedApproveAtRequest');
      const afterExtraBalance = document.getElementById('reschedApproveAfterExtra');
      const balanceReason = rescheduleWorkBalanceUnavailableReason(task);
      if (requestBalance) {
        requestBalance.textContent = task.reschedule_remaining_hours_at_request == null
          ? balanceReason
          : fmtRescheduleWorkBalance(task.reschedule_remaining_hours_at_request);
        requestBalance.style.color = task.reschedule_remaining_hours_at_request == null
          ? '#b45309'
          : task.reschedule_remaining_hours_at_request < 0 ? '#dc2626' : '#15803d';
      }
      if (afterExtraBalance) {
        afterExtraBalance.textContent = task.reschedule_remaining_hours_after_requested_extra == null
          ? balanceReason
          : fmtRescheduleWorkBalance(task.reschedule_remaining_hours_after_requested_extra);
        afterExtraBalance.style.color = task.reschedule_remaining_hours_after_requested_extra == null
          ? '#b45309'
          : task.reschedule_remaining_hours_after_requested_extra < 0 ? '#dc2626' : '#15803d';
      }
      let reqLabel = '—';
      try { reqLabel = fmtDateOnly(task.reschedule_requested_date) || '—'; } catch (_) { /* ignore */ }
      set('reschedApproveRequested', reqLabel);
      const wrap = document.getElementById('reschedApproveCustomWrap');
      const changeTarget = document.getElementById('reschedApproveChangeTarget');
      const targetDate = document.getElementById('reschedApproveDate');
      const extraHours = document.getElementById('reschedApproveExtraHours');
      const currentTarget = document.getElementById('reschedApproveCurrentTarget');
      const targetStatus = document.getElementById('reschedApproveTargetStatus');
      const finalTarget = document.getElementById('reschedApproveFinalTarget');
      const requestedHours = Number(task.reschedule_requested_additional_hours) || 0;
      if (extraHours) extraHours.value = String(requestedHours);
      if (changeTarget) changeTarget.checked = false;
      if (wrap) wrap.hidden = true;
      if (targetDate) targetDate.value = String(task.reschedule_requested_date || '').slice(0, 10);
      if (currentTarget) currentTarget.textContent = task.target_date ? fmtDate(task.target_date) : 'No current target date.';
      if (targetStatus) {
        targetStatus.textContent = 'Calculating…';
        targetStatus.style.color = '';
      }
      if (finalTarget) {
        finalTarget.textContent = 'Calculating…';
        finalTarget.style.color = '';
        finalTarget.style.fontWeight = '';
      }
      showReschedApproveModalEl(modal);
      refreshReschedulePreview();
    }

    function closeReschedApproveModal() {
      hideReschedApproveModalEl(document.getElementById('reschedApproveModal'));
      _reschedApproveTask = null;
    }

    async function confirmReschedApprove() {
      const task = _reschedApproveTask;
      if (!task?.id) return;
      const msg = document.getElementById('reschedApproveFormMsg');
      const changeTarget = document.getElementById('reschedApproveChangeTarget')?.checked;
      const targetDate = document.getElementById('reschedApproveDate')?.value;
      const additionalHours = Number(document.getElementById('reschedApproveExtraHours')?.value);
      if (!Number.isFinite(additionalHours) || additionalHours < 0) {
        if (msg) { msg.style.display = ''; msg.textContent = 'Additional hours must be a non-negative number.'; }
        return;
      }
      if (changeTarget && !targetDate) {
        if (msg) { msg.style.display = ''; msg.textContent = 'Please choose a new target date.'; }
        return;
      }
      const body = {
        change_target_date: !!changeTarget,
        additional_hours: additionalHours,
      };
      if (changeTarget) body.target_date = targetDate;
      try {
        await api(`/tasks/${task.id}/reschedule-request/approve`, { method: 'PATCH', body });
        closeReschedApproveModal();
        showToast('Reschedule approved — deadline updated (no re-accept) ✅', 'success');
        loadRescheduleRequests({ quiet: true });
        refreshNavBadges();
      } catch (err) {
        if (msg) { msg.style.display = ''; msg.textContent = err.message; }
        else showToast(err.message, 'error');
      }
    }

    __tfReadyFns.push(() => {
      const bindOnce = (id, evt, fn) => {
        const el = document.getElementById(id);
        if (!el || el.dataset.tfBound === '1') return;
        el.dataset.tfBound = '1';
        el.addEventListener(evt, fn);
      };
      bindOnce('closeReschedApproveModal', 'click', closeReschedApproveModal);
      bindOnce('cancelReschedApproveModal', 'click', closeReschedApproveModal);
      bindOnce('confirmReschedApproveBtn', 'click', () => { confirmReschedApprove(); });
      bindOnce('reschedApproveExtraHours', 'input', refreshReschedulePreview);
      bindOnce('reschedApproveChangeTarget', 'change', (event) => {
        const wrap = document.getElementById('reschedApproveCustomWrap');
        if (wrap) wrap.hidden = !event.currentTarget.checked;
        refreshReschedulePreview();
      });
      bindOnce('reschedApproveDate', 'change', refreshReschedulePreview);
    });

    // ─── Corrections view (employee) ──────────────────────────────────────────────
    async function loadCorrections() {
      if (els.correctionsTableBody) {
        els.correctionsTableBody.innerHTML = `<tr><td colspan="6" class="empty-state">Loading corrections…</td></tr>`;
      }
      if (els.correctionsList) {
        els.correctionsList.innerHTML = '<div class="empty-state">Loading corrections…</div>';
      }
      try {
        const allTasks = await api('/tasks/my');
        const corrections = allTasks.filter((t) => t.verification_status === 'Verification Rejected');
        renderCorrectionsTable(corrections);
        renderCorrectionsList(corrections);
      } catch (err) { showToast(err.message, 'error'); }
    }

    // Desktop table view — same data as the card view below, just laid out as rows.
    function renderCorrectionsTable(tasks) {
      const tbody = els.correctionsTableBody;
      if (!tbody) return;
      if (!tasks.length) {
        tbody.innerHTML = `<tr><td colspan="6" class="empty-state"><span class="emoji">✅</span>No corrections — you're all good!</td></tr>`;
        return;
      }
      tbody.innerHTML = '';
      tasks.forEach((task, index) => {
        const tr = document.createElement('tr');

        const tdSr = document.createElement('td');
        tdSr.innerHTML = `<span class="sr-number">${index + 1}</span>`;

        const tdDetails = document.createElement('td');
        tdDetails.className = 'task-name-cell';
        tdDetails.innerHTML = buildTaskDetailsHtml(task, { showAssignee: false });

        const tdNote = document.createElement('td');
        tdNote.innerHTML = `
          <div class="correction-note-box" style="margin:0">
            <div class="correction-note-label">↩ From <strong>${escapeHtml(task.verifier?.full_name ?? 'Verifier')}</strong>:</div>
            <div class="correction-note-text">${escapeHtml(task.verification_note ?? '(no note)')}</div>
            ${task.correction_voice_url ? `<a href="${task.correction_voice_url}" target="_blank" rel="noopener" class="attachment-link" style="margin-top:6px;display:inline-block">🎤 Voice note</a>` : ''}
          </div>
        `;

        const tdPriority = document.createElement('td');
        tdPriority.innerHTML = `<span class="pill pill-${task.priority}">${task.priority}</span>`;

        const tdStatus = document.createElement('td');
        tdStatus.innerHTML = `<span class="pill pill-InProgress">${escapeHtml(task.status)}</span>`;

        const tdActions = document.createElement('td');
        const actionsWrap = document.createElement('div');
        actionsWrap.className = 'task-actions';
        actionsWrap.appendChild(makeActionBtn('action-start', '🔄 Resend for Verification', () => openResendVerifyModal(task)));
        tdActions.appendChild(actionsWrap);

        tr.append(tdSr, tdDetails, tdNote, tdPriority, tdStatus, tdActions);
        tbody.appendChild(tr);
      });
    }

    function renderCorrectionsList(tasks) {
      if (!tasks.length) {
        els.correctionsList.innerHTML = `<div class="empty-state"><span class="emoji">✅</span>No corrections — you're all good!</div>`;
        return;
      }
      els.correctionsList.innerHTML = '';
      tasks.forEach((task) => {
        const card = document.createElement('div');
        card.className = `task-card priority-${task.priority}`;
        card.innerHTML = `
          <div class="task-card-top">
            <div>
              <div class="task-card-project">${escapeHtml(task.project?.name ?? '—')}</div>
              <div class="task-card-type">${escapeHtml(task.task_type?.name ?? '—')} · ${escapeHtml(task.department?.name ?? '—')}</div>
            </div>
            <span class="pill pill-Rejected">Correction Needed</span>
          </div>
          <p class="task-card-desc">${escapeHtml(task.description)}</p>
          <div class="correction-note-box">
            <div class="correction-note-label">↩ Correction note from <strong>${escapeHtml(task.verifier?.full_name ?? 'Verifier')}</strong>:</div>
            <div class="correction-note-text">${escapeHtml(task.verification_note ?? '(no note)')}</div>
            ${task.correction_voice_url ? `<a href="${task.correction_voice_url}" target="_blank" rel="noopener" class="attachment-link" style="margin-top:6px;display:inline-block">🎤 Voice note from verifier</a>` : ''}
          </div>
          ${task.verification_attachment_urls?.length ? `<div class="task-meta">${task.verification_attachment_urls.map((u, i) => `<a href="${u}" target="_blank" rel="noopener" class="attachment-link">📎 Your file ${i + 1}</a>`).join(' ')}</div>` : ''}
          <div class="task-card-footer">
            <span class="pill pill-InProgress">${task.status}</span>
            <div class="task-actions" id="corr-actions-${task.id}"></div>
          </div>
        `;
        const actionsEl = card.querySelector(`#corr-actions-${task.id}`);
        actionsEl.appendChild(makeActionBtn('action-start', '🔄 Resend for Verification', () => openResendVerifyModal(task)));
        els.correctionsList.appendChild(card);
      });
    }

    // Resend for verification (employee after correction — verifier is already known)
    function openResendVerifyModal(task) {
      state.pendingTaskId = task.id;
      state.pendingVerifierId = task.verifier?.id ?? null;
      els.resendVerifierName.textContent = task.verifier?.full_name ?? 'the verifier';
      els.resendVerifyFormMsg.hidden = true;
      els.resendFiles.value = '';
      els.resendVerifyModal.hidden = false;
    }
    els.closeResendVerifyModal?.addEventListener('click', () => { els.resendVerifyModal.hidden = true; });
    els.cancelResendVerifyModal?.addEventListener('click', () => { els.resendVerifyModal.hidden = true; });
    els.resendVerifyForm?.addEventListener('submit', async (e) => {
      e.preventDefault(); els.resendVerifyFormMsg.hidden = true;
      try {
        if (!state.pendingVerifierId) {
          throw new Error('Verifier not found — please contact your admin');
        }
        // The resend dialog steps aside while the checklist is open, and returns if the checklist is closed.
        els.resendVerifyModal.hidden = true;
        const answers = await requestChecklist({ taskId: state.pendingTaskId });
        if (!answers) {
          els.resendVerifyModal.hidden = false;
          return;
        }
        const formData = new FormData();
        formData.append('verifier_id', state.pendingVerifierId);
        formData.append('checklist', JSON.stringify(answers.checklist));
        const files = [...els.resendFiles.files].slice(0, 3);
        files.forEach((f) => formData.append('verification_files', f));
        const sent = await api(`/tasks/${state.pendingTaskId}/send-for-verification`, {
          method: 'PATCH', body: formData, isForm: true
        });
        const wa = sent?._whatsapp;
        const parts = (wa?.recipients || []).map((r) => {
          if (r.ok) return `${r.label} ✓`;
          if (r.reason === 'shared_placeholder_number') {
            return `${r.label} ✗ (WhatsApp number shared/default — update in Employees)`;
          }
          return `${r.label} ✗${r.reason ? ` (${r.reason})` : ''}`;
        });
        const summary = parts.join(' · ') || wa?.to || '—';
        if (wa?.ok) {
          showToast(`Resent for verification ✅ WhatsApp → ${summary}`, 'success');
        } else {
          showToast(`Resent, but verifier WhatsApp issue → ${summary}`, 'error');
        }
        els.resendVerifyModal.hidden = true;
        // New Year celebration popup (Jan 1 only)
        if (typeof window.__showNewYearVerifyPopup === 'function') window.__showNewYearVerifyPopup();
        loadCorrections();
      } catch (err) {
        els.resendVerifyModal.hidden = false;
        els.resendVerifyFormMsg.textContent = err.message;
        els.resendVerifyFormMsg.hidden = false;
      }
    });

    function renderVerificationsTable(tbody, tasks) {
      if (!tasks || tasks.length === 0) {
        tbody.innerHTML = `<tr><td colspan="10" class="empty-state"><span class="emoji">📭</span>No verification requests</td></tr>`;
        return;
      }
      tbody.innerHTML = '';
      tasks.forEach((task, index) => {
        const tr = document.createElement('tr');

        // Task Sr No
        const tdSr = document.createElement('td');
        tdSr.className = 'col-tasksr';
        tdSr.textContent = index + 1;

        // Project
        const tdProject = document.createElement('td');
        tdProject.className = 'col-vproject';
        tdProject.innerHTML = `<strong style="font-weight:600">${escapeHtml(task.project?.name ?? '—')}</strong>`;

        // Task Type
        const tdTaskType = document.createElement('td');
        tdTaskType.className = 'col-vtasktype';
        tdTaskType.textContent = task.task_type?.name ?? '—';

        // Description / task details
        const tdDesc = document.createElement('td');
        tdDesc.className = 'col-vdesc';
        tdDesc.textContent = task.description || '—';
        if (task.description) tdDesc.title = task.description;

        // Submitted By (person who did the task and sent for verification)
        const tdSubmittedBy = document.createElement('td');
        tdSubmittedBy.className = 'col-vsubmitted';
        tdSubmittedBy.innerHTML = `<strong style="font-weight:600">${escapeHtml(task.assigned_to_user?.full_name ?? '—')}</strong>`;

        // Pending with — who currently holds verification
        const tdPendingWith = document.createElement('td');
        tdPendingWith.className = 'col-vpending';
        tdPendingWith.innerHTML = `<strong style="font-weight:600">${escapeHtml(task.verifier?.full_name ?? '—')}</strong>`;

        // Verification timer — due time and time left / overdue, from Start Verification + chosen hours
        const tdTimer = document.createElement('td');
        tdTimer.className = 'col-vtimer';
        if (!verificationHasStarted(task)) {
          tdTimer.innerHTML = `<div class="vt-timer vt-timer--idle"><span class="vt-timer-main">Not started</span></div>`;
        } else if (isVerificationOnLeave(task)) {
          const due = verificationWorkDueDate(task);
          const resumeAt = verificationLeaveIntervals(task, task.verification_started_at)
            .find((interval) => interval.heldAt <= new Date() && new Date() < interval.resumeAt)?.resumeAt;
          tdTimer.innerHTML = `<div class="vt-timer vt-timer--idle">`
            + `<span class="vt-timer-main">Paused for approved leave${resumeAt ? ` until ${escapeHtml(fmtDate(resumeAt.toISOString()))}` : ''}</span>`
            + `${due ? `<span class="vt-timer-due">Due ${escapeHtml(fmtDate(due.toISOString()))}</span>` : ''}</div>`;
        } else {
          const due = verificationWorkDueDate(task);
          const fmtHm = (h) => {
            const mins = Math.round(h * 60);
            return `${Math.floor(mins / 60)}h ${mins % 60}m`;
          };
          if (!due) {
            tdTimer.innerHTML = `<div class="vt-timer vt-timer--idle"><span class="vt-timer-main">—</span></div>`;
          } else if (isVerificationOverdueTask(task)) {
            const over = verificationOverdueWorkingHours(task);
            tdTimer.innerHTML = `<div class="vt-timer vt-timer--overdue">`
              + `<span class="vt-timer-main">Overdue by ${escapeHtml(fmtHm(over))}</span>`
              + `<span class="vt-timer-due">Due ${escapeHtml(fmtDate(due.toISOString()))}</span></div>`;
          } else {
            const left = elapsedWorkingHoursBetween(new Date(), due);
            tdTimer.innerHTML = `<div class="vt-timer vt-timer--running">`
              + `<span class="vt-timer-main">${escapeHtml(fmtHm(left))} left</span>`
              + `<span class="vt-timer-due">Due ${escapeHtml(fmtDate(due.toISOString()))}</span></div>`;
          }
        }

        // Attachments
        const tdAttach = document.createElement('td');
        tdAttach.className = 'col-vattach';
        const links = [];
        if (task.attachment_url) {
          links.push(`<a href="${task.attachment_url}" target="_blank" rel="noopener" class="media-link" title="View attachment">📎</a>`);
        }
        if (task.voice_note_url) {
          links.push(`<a href="${task.voice_note_url}" target="_blank" rel="noopener" class="media-link" title="Play voice note">🎤</a>`);
        }
        tdAttach.innerHTML = links.length ? links.join(' ') : `<span class="media-none">—</span>`;

        // Sent for verification date/time (when employee clicked Send for verification)
        const tdDate = document.createElement('td');
        tdDate.className = 'col-vdate';
        const sentAt =
          task.sent_for_verification_at ||
          task.first_sent_for_verification_at ||
          null;
        tdDate.textContent = sentAt ? fmtSheetDateTime(sentAt) : '—';

        // Keep follow-up actions grouped in a compact menu after verification starts.
        const tdActions = document.createElement('td');
        tdActions.className = 'col-vactions row-actions';

        function showVerifyActions() {
          tdActions.innerHTML = '';
          tdActions.appendChild(buildVerificationActionMenu(task));
          appendForwardVerificationBtn(tdActions, task);
          appendUpdationVerificationBtn(tdActions, task);
        }

        // Actions — "Start Verification" → then Verify or Send for Correction
        if (verificationHasStarted(task)) {
          // Already started (recorded on the task itself) — show verify/correction buttons directly
          showVerifyActions();
        } else {
          const startBtn = makeIconActionBtn('action-start', 'Start Verification', VERIFY_ICON_START, async () => {
            await clickStartVerification(task, tdActions, startBtn);
          });
          tdActions.appendChild(startBtn);
          appendForwardVerificationBtn(tdActions, task);
          appendUpdationVerificationBtn(tdActions, task);
        }
        tr.append(tdSr, tdProject, tdTaskType, tdDesc, tdSubmittedBy, tdPendingWith, tdTimer, tdAttach, tdDate, tdActions);
        tbody.appendChild(tr);
      });
    }

    // ─── Reschedule ───────────────────────────────────────────────────────────────
    let rescheduleTask = null;
    function openRescheduleModal(task) {
      //   state.pendingTaskId = taskId; els.rescheduleFormMsg.hidden = true;
      //   els.rescheduleDate.value = toDatetimeLocalValue(currentTargetDate);
      //   els.rescheduleModal.hidden = false;
      // }
      // els.closeRescheduleModal?.addEventListener('click', () => { els.rescheduleModal.hidden = true; });
      // els.cancelRescheduleModal?.addEventListener('click', () => { els.rescheduleModal.hidden = true; });
      // els.rescheduleForm?.addEventListener('submit', async (e) => {
      //   e.preventDefault(); els.rescheduleFormMsg.hidden = true;
      //   try {
      //     await api(`/tasks/${state.pendingTaskId}/reschedule`, {
      //       method: 'PATCH', body: { target_date: els.rescheduleDate.value }
      //     });
      //     showToast('Task rescheduled ✅', 'success');
      //     els.rescheduleModal.hidden = true; reloadCurrentTaskView(); refreshNavBadges();
      //   } catch (err) { els.rescheduleFormMsg.textContent = err.message; els.rescheduleFormMsg.hidden = false; }
      // });


      state.pendingTaskId = task.id; rescheduleTask = task; els.rescheduleFormMsg.hidden = true;
      els.rescheduleDate.value = toDatetimeLocalValue(task.target_date);
      els.rescheduleAdditionalHours.value = '0';
      els.rescheduleReason.value = '';
      refreshRescheduleHoursPreview(task);
      els.rescheduleModal.hidden = false;
    };
    function refreshRescheduleHoursPreview(task) {
      const preview = document.getElementById('reschedule-hours-preview');
      if (!preview) return;
      const additionalHours = Number(els.rescheduleAdditionalHours.value);
      if (!Number.isFinite(additionalHours) || additionalHours < 0) {
        preview.textContent = 'Additional hours must be a non-negative number.';
        return;
      }
      const currentHours = Math.max(
        0,
        Number(task.original_hours_to_complete) || 0,
        Number(task.hours_to_complete) || 0,
      );
      const timerHours = additionalHours > 0 ? additionalHours : currentHours;
      preview.textContent = `Timer after acceptance: ${fmtHrsLabel(timerHours)}.`;
    }
    els.rescheduleAdditionalHours?.addEventListener('input', () => {
      if (rescheduleTask) refreshRescheduleHoursPreview(rescheduleTask);
    });
    els.closeRescheduleModal?.addEventListener('click', () => { els.rescheduleModal.hidden = true; });
    els.cancelRescheduleModal?.addEventListener('click', () => { els.rescheduleModal.hidden = true; });
    els.rescheduleForm?.addEventListener('submit', async (e) => {
      e.preventDefault(); els.rescheduleFormMsg.hidden = true;
      try {
        const additionalHours = Number(els.rescheduleAdditionalHours.value);
        if (!Number.isFinite(additionalHours) || additionalHours < 0) {
          throw new Error('Additional hours must be a non-negative number.');
        }
        await api(`/tasks/${state.pendingTaskId}/reschedule`, {
          method: 'PATCH',
          body: {
            target_date: els.rescheduleDate.value,
            reason: els.rescheduleReason.value,
            additional_hours: additionalHours,
          }
        });
        showToast(`Task rescheduled${additionalHours ? ` with ${additionalHours} extra hour${additionalHours === 1 ? '' : 's'}` : ''} ✅`, 'success');
        els.rescheduleModal.hidden = true; els.rescheduleReason.value = ''; els.rescheduleAdditionalHours.value = '0'; reloadCurrentTaskView(); refreshNavBadges();
      } catch (err) { els.rescheduleFormMsg.textContent = err.message; els.rescheduleFormMsg.hidden = false; }
    });


    //17th july chg above
    // ─── Reschedule request (employee — goes to admin for approval) ───────────────
    function openReschedRequestModal(taskId) {
      state.pendingTaskId = taskId; els.reschedRequestFormMsg.hidden = true;
      els.reschedreqDate.value = ''; els.reschedreqAdditionalHours.value = ''; els.reschedreqReason.value = '';
      els.reschedRequestModal.hidden = false;
    }
    els.closeReschedRequestModal?.addEventListener('click', () => { els.reschedRequestModal.hidden = true; });
    els.cancelReschedRequestModal?.addEventListener('click', () => { els.reschedRequestModal.hidden = true; });
    els.reschedRequestForm?.addEventListener('submit', async (e) => {
      e.preventDefault(); els.reschedRequestFormMsg.hidden = true;
      try {
        const additionalHours = Number(els.reschedreqAdditionalHours.value);
        const request = await api(`/tasks/${state.pendingTaskId}/reschedule-request`, {
          method: 'POST',
          body: {
            requested_date: els.reschedreqDate.value,
            additional_hours: additionalHours,
            reason: els.reschedreqReason.value
          }
        });
        if (Number(request.reschedule_requested_additional_hours) !== additionalHours) {
          els.reschedRequestModal.hidden = true;
          reloadCurrentTaskView();
          refreshNavBadges();
          showToast('Request was submitted, but the server did not save the additional hours. Ask an admin to reject it, then retry after the backend is updated.', 'error');
          return;
        }
        showToast('Reschedule request sent ✅', 'success');
        els.reschedRequestModal.hidden = true; reloadCurrentTaskView(); refreshNavBadges();
      } catch (err) { els.reschedRequestFormMsg.textContent = err.message; els.reschedRequestFormMsg.hidden = false; }
    });

    // ─── Reassign ─────────────────────────────────────────────────────────────────
    function openReassignModal(taskId) {
      state.pendingTaskId = taskId; els.reassignFormMsg.hidden = true;
      fillSelect(els.reassignEmployee, state.master.employees, { placeholder: 'Select employee', labelKey: 'full_name' });
      els.reassignModal.hidden = false;
    }
    els.closeReassignModal?.addEventListener('click', () => { els.reassignModal.hidden = true; });
    els.cancelReassignModal?.addEventListener('click', () => { els.reassignModal.hidden = true; });
    els.reassignForm?.addEventListener('submit', async (e) => {
      e.preventDefault(); els.reassignFormMsg.hidden = true;
      try {
        await api(`/tasks/${state.pendingTaskId}/reassign`, {
          method: 'PATCH', body: { assigned_to: els.reassignEmployee.value }
        });
        showToast('Task reassigned ✅', 'success');
        els.reassignModal.hidden = true; reloadCurrentTaskView();
      } catch (err) { els.reassignFormMsg.textContent = err.message; els.reassignFormMsg.hidden = false; }
    });

    // ─── Tickets ──────────────────────────────────────────────────────────────────

    const TICKET_CATEGORY_LABELS = {
      'Technical': '🔧 Technical',
      'Task': '📋 Task related',
      'Access': '🔑 Access / Login',
      'Other': '📌 Other',
      'General': '📌 General'
    };

    // Categories that require screenshot / screen recording
    const TICKET_NEEDS_MEDIA = new Set(['Technical', 'Access']);

    function openTicketModal(taskId, taskDescription) {
      state.pendingTaskId = taskId || null;
      els.ticketFormMsg.hidden = true;
      els.ticketDescription.value = '';
      document.getElementById('ticket-category').value = '';
      document.getElementById('ticketMediaFields').hidden = true;
      const mediaInput = document.getElementById('ticket-media');
      if (mediaInput) mediaInput.value = '';

      // Task banner
      const banner = document.getElementById('ticketTaskBanner');
      const bannerText = document.getElementById('ticketTaskBannerText');
      if (taskId && taskDescription) {
        bannerText.textContent = taskDescription.length > 80
          ? taskDescription.slice(0, 80) + '…'
          : taskDescription;
        banner.hidden = false;
        document.getElementById('ticket-category').value = 'Task';
        document.getElementById('ticketMediaFields').hidden = true;
      } else {
        banner.hidden = true;
      }

      els.ticketModal.hidden = false;
    }

    // Show/hide media upload when category changes
    document.getElementById('ticket-category')?.addEventListener('change', function () {
      const mediaWrap = document.getElementById('ticketMediaFields');
      mediaWrap.hidden = !TICKET_NEEDS_MEDIA.has(this.value);
      if (mediaWrap.hidden) {
        const mi = document.getElementById('ticket-media');
        if (mi) mi.value = '';
      }
    });

    els.openRaiseTicket?.addEventListener('click', () => openTicketModal(null));
    els.closeTicketModal?.addEventListener('click', () => { els.ticketModal.hidden = true; });
    els.cancelTicketModal?.addEventListener('click', () => { els.ticketModal.hidden = true; });

    els.ticketForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      els.ticketFormMsg.hidden = true;

      const category = document.getElementById('ticket-category').value;
      const description = els.ticketDescription.value.trim();
      if (!category) { els.ticketFormMsg.textContent = 'Please select a category'; els.ticketFormMsg.hidden = false; return; }
      if (!description) { els.ticketFormMsg.textContent = 'Please describe the issue'; els.ticketFormMsg.hidden = false; return; }

      try {
        const mediaInput = document.getElementById('ticket-media');
        const hasMedia = mediaInput && mediaInput.files[0] && TICKET_NEEDS_MEDIA.has(category);

        if (hasMedia) {
          // Use FormData so the media file goes through the backend (same pattern as task attachments)
          const formData = new FormData();
          formData.append('task_id', state.pendingTaskId || '');
          formData.append('category', category);
          formData.append('description', description);
          formData.append('media', mediaInput.files[0]);
          await api('/tickets', { method: 'POST', body: formData, isForm: true });
        } else {
          await api('/tickets', { method: 'POST', body: { task_id: state.pendingTaskId, category, description } });
        }

        showToast('Ticket raised ✅', 'success');
        els.ticketModal.hidden = true;
        if (state.activeView === 'tickets') loadTickets();
        reloadCurrentTaskView();
        refreshNavBadges();
      } catch (err) {
        els.ticketFormMsg.textContent = err.message;
        els.ticketFormMsg.hidden = false;
      }
    });

    // ─── Updation Modal (verifier/admin → employee: request task updation) ──────────
    let _updationPreviewSeq = 0;

    function formatUpdationWorkTime(hours) {
      if (hours == null || !Number.isFinite(Number(hours))) return 'Unavailable';
      const absoluteHours = Math.round(Math.abs(Number(hours)) * 100) / 100;
      const formattedHours = absoluteHours.toFixed(2).replace(/\.?0+$/, '');
      if (Number(hours) < 0) return `Overdue by ${formattedHours} working hours`;
      if (Number(hours) === 0) return 'No time remaining';
      return `${formattedHours} working hours`;
    }

    function updationWorkTimeUnavailableReason(preview) {
      if (!Object.prototype.hasOwnProperty.call(preview, 'remaining_work_hours_at_submission')) {
        return 'Backend update required; restart or redeploy the API.';
      }
      const reasons = {
        missing_submission_timestamp: 'Submission time is not recorded.',
        missing_work_deadline: 'Employee work deadline is not available.',
        invalid_task_timestamp: 'Task timestamps are invalid.',
      };
      return reasons[preview.remaining_work_time_reason] || 'Time balance is unavailable for this task.';
    }

    /** The new extra hours are the full employee timer after updation is sent. */
    async function refreshUpdationPreview() {
      const task = state.updationTask;
      const finalEl = document.getElementById('updationFinalTarget');
      const infoEl = document.getElementById('updationHoursInfo');
      const statusEl = document.getElementById('updationTargetStatus');
      const timeAtSubmissionEl = document.getElementById('updationTimeAtSubmission');
      const timeAfterExtraEl = document.getElementById('updationTimeAfterExtra');
      if (!task?.id || !finalEl) return;
      const hours = Math.max(0, Number(document.getElementById('updation-extra-work')?.value) || 0);
      const seq = ++_updationPreviewSeq;
      try {
        const query = new URLSearchParams({ extra_hours: String(hours) });
        const changeTarget = document.getElementById('updation-change-target')?.checked;
        const newTarget = document.getElementById('updation-new-due')?.value || '';
        if (changeTarget && newTarget) query.set('target_date', newTarget);
        const p = await api(`/tasks/${task.id}/updation-preview?${query.toString()}`);
        if (seq !== _updationPreviewSeq) return;
        const unavailableReason = updationWorkTimeUnavailableReason(p);
        if (timeAtSubmissionEl) {
          timeAtSubmissionEl.textContent = p.remaining_work_hours_at_submission == null
            ? unavailableReason
            : formatUpdationWorkTime(p.remaining_work_hours_at_submission);
        }
        if (timeAfterExtraEl) {
          timeAfterExtraEl.textContent = p.timer_hours_after_updation == null
            ? unavailableReason
            : `${formatUpdationWorkTime(p.timer_hours_after_updation)} from now`;
        }
        const currentDue = document.getElementById('updationCurrentDue');
        if (currentDue) {
          currentDue.innerHTML = p.target_date
            ? `<strong>${escapeHtml(fmtDate(p.target_date))}</strong>`
            : 'This task has no target date yet.';
        }
        finalEl.textContent = p.final_target
          ? `Projected employee due (extra work hours from now): ${fmtDate(p.final_target)}`
          : `Projected employee due unavailable: ${unavailableReason}`;
        finalEl.style.color = p.exceeds ? '#dc2626' : '';
        finalEl.style.fontWeight = p.exceeds ? '700' : '';
        if (statusEl) {
          statusEl.textContent = p.timer_hours_after_updation == null
            ? unavailableReason
            : !p.target_date
              ? 'No original target date to compare.'
              : p.exceeds
                ? 'Projected employee due exceeds the target date. The date stays unchanged unless you choose a new one.'
                : 'Projected employee due is within the target date. The date will remain unchanged.';
          statusEl.style.color = p.timer_hours_after_updation == null
            ? '#dc2626'
            : !p.target_date ? '' : p.exceeds ? '#dc2626' : '#15803d';
        }
        if (infoEl) {
          if (p.total_hours == null) {
            infoEl.textContent = unavailableReason;
          } else {
            infoEl.textContent =
              `${hours}h extra work granted = ${p.total_hours}h timer from when updation is sent`;
          }
        }
      } catch (err) {
        if (seq !== _updationPreviewSeq) return;
        const currentDue = document.getElementById('updationCurrentDue');
        if (currentDue?.textContent === 'Loading current target date…') {
          currentDue.textContent = 'Could not load the current target date.';
        }
        finalEl.textContent = `Final target unavailable (${err.status ? `HTTP ${err.status}` : err.message || 'error'})`;
        finalEl.style.color = '';
        finalEl.style.fontWeight = '';
        if (statusEl) {
          statusEl.textContent = 'Could not check the target date impact.';
          statusEl.style.color = '#dc2626';
        }
      }
    }

    function openUpdationModal(taskOrId) {
      const task = taskOrId && typeof taskOrId === 'object' ? taskOrId : { id: taskOrId };
      state.pendingTaskId = task.id;
      state.updationTask = task;
      const note = document.getElementById('updation-note');
      const msg = document.getElementById('updationFormMsg');
      const modal = document.getElementById('updationModal');
      if (note) note.value = '';
      if (msg) msg.hidden = true;
      const currentDue = document.getElementById('updationCurrentDue');
      if (currentDue) currentDue.textContent = 'Loading current target date…';
      const timeAtSubmission = document.getElementById('updationTimeAtSubmission');
      const timeAfterExtra = document.getElementById('updationTimeAfterExtra');
      if (timeAtSubmission) timeAtSubmission.textContent = 'Calculating…';
      if (timeAfterExtra) timeAfterExtra.textContent = 'Calculating…';
      const changeTarget = document.getElementById('updation-change-target');
      if (changeTarget) changeTarget.checked = false;
      const newDueWrap = document.getElementById('updationNewDueWrap');
      if (newDueWrap) newDueWrap.hidden = true;
      const newDue = document.getElementById('updation-new-due');
      if (newDue) newDue.value = '';
      const extraWork = document.getElementById('updation-extra-work');
      if (extraWork) extraWork.value = '';
      const hoursInfo = document.getElementById('updationHoursInfo');
      if (hoursInfo) hoursInfo.textContent = 'Calculating…';
      const status = document.getElementById('updationTargetStatus');
      if (status) {
        status.textContent = 'Calculating…';
        status.style.color = '';
      }
      refreshUpdationPreview();
      if (modal) modal.hidden = false;
    }

    function closeUpdationModal() {
      const modal = document.getElementById('updationModal');
      if (modal) modal.hidden = true;
    }
    document.getElementById('closeUpdationModal')?.addEventListener('click', closeUpdationModal);
    document.getElementById('cancelUpdationModal')?.addEventListener('click', closeUpdationModal);
    document.getElementById('updation-change-target')?.addEventListener('change', (e) => {
      const wrap = document.getElementById('updationNewDueWrap');
      const newDue = document.getElementById('updation-new-due');
      const enabled = e.currentTarget.checked;
      if (wrap) wrap.hidden = !enabled;
      if (!enabled && newDue) newDue.value = '';
      refreshUpdationPreview();
    });
    document.getElementById('updation-new-due')?.addEventListener('input', refreshUpdationPreview);
    document.getElementById('updationForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const note = (document.getElementById('updation-note')?.value || '').trim();
      const msgEl = document.getElementById('updationFormMsg');
      const changeTarget = document.getElementById('updation-change-target')?.checked;
      const newDue = document.getElementById('updation-new-due')?.value || '';
      if (msgEl) msgEl.hidden = true;
      if (!note) {
        if (msgEl) {
          msgEl.textContent = 'Please write an updation note before sending';
          msgEl.hidden = false;
        }
        return;
      }
      if (changeTarget && !newDue) {
        if (msgEl) {
          msgEl.textContent = 'Choose a new target date or uncheck Change target date.';
          msgEl.hidden = false;
        }
        return;
      }
      try {
        await api(`/tasks/${state.pendingTaskId}/send-updation`, {
          method: 'PATCH',
          body: (() => {
            const payload = { note };
            // Extra hours are added to the task's hours; the target date changes only if a new one is given
            payload.extra_work_hours = document.getElementById('updation-extra-work')?.value || '';
            if (changeTarget && newDue) payload.new_target_date = newDue;
            return payload;
          })(),
        });
        showToast('Updation request sent ✅', 'success');
        closeUpdationModal();
        loadVerifications({ quiet: true });
      } catch (err) {
        if (msgEl) {
          msgEl.textContent = err.message;
          msgEl.hidden = false;
        } else {
          showToast(err.message, 'error');
        }
      }
    });

    // ─── Load & Render Updations (employee view) ──────────────────────────────────
    async function loadUpdations() {
      const listEl = document.getElementById('updationsList');
      if (listEl) listEl.innerHTML = '<div class="empty-state">Loading updations…</div>';
      try {
        const allTasks = await api('/tasks/my');
        const updations = allTasks.filter(hasPendingUpdation);
        renderUpdationsList(updations);
      } catch (err) { showToast(err.message, 'error'); }
    }

    function renderUpdationsList(tasks) {
      const listEl = document.getElementById('updationsList');
      if (!listEl) return;
      if (!tasks.length) {
        listEl.innerHTML = `<div class="empty-state"><span class="emoji">📝</span>No updations pending — you're all good!</div>`;
        return;
      }
      listEl.innerHTML = '';
      tasks.forEach((task) => {
        const card = document.createElement('div');
        card.className = `task-card priority-${task.priority}`;
        card.innerHTML = `
          <div class="task-card-top">
            <div>
              <div class="task-card-project">${escapeHtml(task.project?.name ?? '—')}</div>
              <div class="task-card-type">${escapeHtml(task.task_type?.name ?? '—')} · ${escapeHtml(task.department?.name ?? '—')}</div>
            </div>
            <span class="pill pill-Pending">📝 Updation Required</span>
          </div>
          <p class="task-card-desc">${escapeHtml(task.description)}</p>
          <div class="correction-note-box">
            <div class="correction-note-label">📝 Updation note from <strong>${escapeHtml(task.verifier?.full_name ?? 'Verifier')}</strong>:</div>
            <div class="correction-note-text">${escapeHtml(task.updation_note ?? '(no note)')}</div>
          </div>
          <div class="task-card-footer">
            <span class="pill pill-InProgress">${task.status}</span>
            <div class="task-actions" id="upd-actions-${task.id}"></div>
          </div>
        `;
        const actionsEl = card.querySelector(`#upd-actions-${task.id}`);
        actionsEl.appendChild(makeActionBtn('action-start', '🔄 Resend for Verification', () => openResendVerifyModal(task)));
        listEl.appendChild(card);
      });
    }

    // ─── Solution Modal (admin / resolver) ───────────────────────────────────────
    let _solvingTicketId = null;

    function openSolutionModal(ticket) {
      _solvingTicketId = ticket.id;
      document.getElementById('solution-text').value = '';
      document.getElementById('solutionFormMsg').hidden = true;

      const info = document.getElementById('solutionTicketInfo');
      info.innerHTML = `
        <div class="solution-ticket-summary">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:6px">
            <span class="pill pill-Pending pill-sm">Open</span>
            <span class="ticket-category-chip">${escapeHtml(TICKET_CATEGORY_LABELS[ticket.category] || ticket.category)}</span>
          </div>
          <p class="solution-ticket-desc">"${escapeHtml(ticket.description.length > 120 ? ticket.description.slice(0, 120) + '…' : ticket.description)}"</p>
          <p class="solution-ticket-meta">
            Raised by <strong>${escapeHtml(ticket.raised_by_user?.full_name ?? '—')}</strong>
            ${ticket.task ? ` · Task: <em>${escapeHtml(ticket.task.description.slice(0, 60))}${ticket.task.description.length > 60 ? '…' : ''}</em>` : ''}
            · ${fmtDate(ticket.created_at)}
          </p>
          ${ticket.attachment_url ? `<div style="margin-top:6px"><a href="${escapeHtml(ticket.attachment_url)}" target="_blank" class="ghost-btn-text" style="font-size:0.8rem">📎 View attached screenshot/recording</a></div>` : ''}
        </div>
      `;
      document.getElementById('solutionModal').hidden = false;
    }

    document.getElementById('closeSolutionModal')?.addEventListener('click', () => { document.getElementById('solutionModal').hidden = true; });
    document.getElementById('cancelSolutionModal')?.addEventListener('click', () => { document.getElementById('solutionModal').hidden = true; });

    document.getElementById('submitSolutionBtn')?.addEventListener('click', async () => {
      const solution = document.getElementById('solution-text').value.trim();
      const msgEl = document.getElementById('solutionFormMsg');
      msgEl.hidden = true;
      if (!solution) { msgEl.textContent = 'Please write a solution before submitting'; msgEl.hidden = false; return; }
      try {
        await api(`/tickets/${_solvingTicketId}/solve`, { method: 'PATCH', body: { solution } });
        showToast('Solution submitted & ticket resolved ✅', 'success');
        document.getElementById('solutionModal').hidden = true;
        loadTickets();
      } catch (err) {
        msgEl.textContent = err.message;
        msgEl.hidden = false;
      }
    });

    // ─── Load & Render ────────────────────────────────────────────────────────────
    async function loadTickets() {
      const titleEl = document.getElementById('ticketsViewTitle');
      const subEl = document.getElementById('ticketsViewSub');
      if (titleEl) titleEl.textContent = '🎫 Tickets';
      if (subEl) subEl.textContent = 'Raise and track support issues.';
      els.ticketsList.innerHTML = '<div class="empty-state">Loading tickets…</div>';
      if (els.ticketsTableBody) {
        els.ticketsTableBody.innerHTML = '<tr><td colspan="6" class="empty-state">Loading tickets…</td></tr>';
      }
      try {
        const tickets = await api('/tickets');
        renderTicketsList(tickets);
      } catch (err) { showToast(err.message, 'error'); }
    }

    async function loadTicketsFiltered(statusFilter) {
      // Update view heading dynamically
      const titleEl = document.getElementById('ticketsViewTitle');
      const subEl = document.getElementById('ticketsViewSub');
      if (titleEl) titleEl.textContent = statusFilter === 'Open' ? '🟠 Open Tickets' : '✅ Resolved Tickets';
      if (subEl) subEl.textContent = statusFilter === 'Open'
        ? 'All open tickets pending resolution.'
        : 'All resolved / closed tickets.';

      els.ticketsList.innerHTML = `<div class="empty-state">Loading ${statusFilter.toLowerCase()} tickets…</div>`;
      if (els.ticketsTableBody) {
        els.ticketsTableBody.innerHTML = `<tr><td colspan="6" class="empty-state">Loading ${statusFilter.toLowerCase()} tickets…</td></tr>`;
      }
      try {
        const tickets = await api('/tickets');
        const filtered = tickets.filter(t => t.status === statusFilter);
        renderTicketsList(filtered, statusFilter);
      } catch (err) { showToast(err.message, 'error'); }
    }

    function renderTicketsList(tickets, statusFilter) {
      const emptyMsg = statusFilter === 'Open' ? '🟠 No open tickets right now'
        : statusFilter === 'Resolved' ? '✅ No resolved tickets yet'
          : '🎫 No tickets yet';
      if (!tickets.length) {
        if (els.ticketsList) {
          els.ticketsList.innerHTML = `<div class="empty-state"><span class="emoji">🎫</span>${emptyMsg}</div>`;
        }
        if (els.ticketsTableBody) {
          els.ticketsTableBody.innerHTML = `<tr><td colspan="6" class="empty-state">${emptyMsg}</td></tr>`;
        }
        return;
      }
      if (els.ticketsList) els.ticketsList.innerHTML = '';
      if (els.ticketsTableBody) els.ticketsTableBody.innerHTML = '';

      const canSolve = state.user.role === 'admin' || !!state.user.can_resolve_tickets || !!state.user.is_mis_executive;

      tickets.forEach((ticket, idx) => {
        const catLabel = TICKET_CATEGORY_LABELS[ticket.category] || ticket.category || '';
        const raisedBy = ticket.raised_by_user?.full_name ?? '—';
        const descShort = ticket.description.length > 100
          ? `${ticket.description.slice(0, 100)}…`
          : ticket.description;
        const taskRef = ticket.task
          ? `${ticket.task.project?.name ? `${ticket.task.project.name} · ` : ''}Task: ${ticket.task.description.slice(0, 60)}${ticket.task.description.length > 60 ? '…' : ''}`
          : '';

        // Mobile card
        const card = document.createElement('div');
        card.className = 'ticket-card';
        card.innerHTML = `
          <div class="ticket-top">
            <div class="ticket-top-left">
              <span class="pill ${ticket.status === 'Open' ? 'pill-Pending' : 'pill-Completed'}">${ticket.status}</span>
              ${catLabel ? `<span class="ticket-category-chip">${escapeHtml(catLabel)}</span>` : ''}
            </div>
            <div class="row-actions"></div>
          </div>
          ${taskRef ? `<div class="ticket-task-ref">🔗 ${escapeHtml(taskRef)}</div>` : ''}
          <p class="ticket-desc">${escapeHtml(ticket.description)}</p>
          ${ticket.attachment_url ? `
            <div class="ticket-media-row">
              <a href="${escapeHtml(ticket.attachment_url)}" target="_blank" class="ticket-media-link">📎 Screenshot / Recording</a>
            </div>` : ''}
          <div class="ticket-meta">
            Raised by <strong>${escapeHtml(raisedBy)}</strong>
            · ${fmtDate(ticket.created_at)}
          </div>
          ${ticket.solution ? `
            <div class="ticket-solution-box">
              <div class="ticket-solution-header">💡 Solution</div>
              <p class="ticket-solution-text">${escapeHtml(ticket.solution)}</p>
              <div class="ticket-solution-meta">
                By <strong>${escapeHtml(ticket.solved_by_user?.full_name ?? '—')}</strong>
                · ${fmtDate(ticket.solution_at)}
              </div>
            </div>` : ''}
        `;
        const cardActions = card.querySelector('.row-actions');
        if (canSolve && ticket.status === 'Open') {
          const solveBtn = document.createElement('button');
          solveBtn.className = 'action-btn action-verify';
          solveBtn.textContent = '💡 Solution';
          solveBtn.addEventListener('click', () => openSolutionModal(ticket));
          cardActions.appendChild(solveBtn);
        }
        els.ticketsList?.appendChild(card);

        // Desktop table row
        if (els.ticketsTableBody) {
          const tr = document.createElement('tr');
          tr.innerHTML = `
            <td class="col-sr">${idx + 1}</td>
            <td>
              <div class="cell-primary">${escapeHtml(descShort)}</div>
              ${taskRef ? `<div class="cell-muted">${escapeHtml(taskRef)}</div>` : ''}
              ${ticket.attachment_url ? `<a href="${escapeHtml(ticket.attachment_url)}" target="_blank" class="ticket-media-link">📎 Attachment</a>` : ''}
              ${ticket.solution ? `<div class="cell-muted" style="margin-top:4px">💡 ${escapeHtml(ticket.solution.slice(0, 80))}${ticket.solution.length > 80 ? '…' : ''}</div>` : ''}
            </td>
            <td>${escapeHtml(catLabel || '—')}</td>
            <td>${escapeHtml(raisedBy)}<div class="cell-muted">${fmtDate(ticket.created_at)}</div></td>
            <td class="col-status"><span class="pill ${ticket.status === 'Open' ? 'pill-Pending' : 'pill-Completed'}">${ticket.status}</span></td>
            <td class="col-actions"><div class="row-actions"></div></td>
          `;
          const rowActions = tr.querySelector('.row-actions');
          if (canSolve && ticket.status === 'Open') {
            const solveBtn = document.createElement('button');
            solveBtn.className = 'action-btn action-verify';
            solveBtn.textContent = '💡 Solution';
            solveBtn.addEventListener('click', () => openSolutionModal(ticket));
            rowActions.appendChild(solveBtn);
          } else {
            rowActions.textContent = '—';
          }
          els.ticketsTableBody.appendChild(tr);
        }
      });
    }

    // ─── Leave: apply (everyone) ───────────────────────────────────────────────────
    async function fillLeaveBuddySelect() {
      const sel = els.leaveBuddy || document.getElementById('leave-buddy');
      if (!sel) return;
      sel.innerHTML = '<option value="">Loading buddies…</option>';
      sel.disabled = true;
      try {
        // Dedicated endpoint (any employee). Prefer same department (e.g. Engineering).
        let employees = await api('/leaves/buddies').catch(() => null);
        if (!employees) {
          // Fallback for older deploys
          employees = await api('/master/employees');
        }
        sel.innerHTML = '<option value="">Select buddy…</option>';
        const list = (employees || [])
          .filter((e) => e.is_active !== false && e.id !== state.user.id && (e.role || '').toLowerCase() !== 'client')
          .sort((a, b) => String(a.full_name || '').localeCompare(String(b.full_name || '')));
        if (!list.length) {
          sel.innerHTML = '<option value="">No colleagues in your department</option>';
          if (els.leaveFormMsg) {
            els.leaveFormMsg.textContent =
              'No buddy found in your department. Check that colleagues have the same department name (e.g. MDO OFFICE).';
            els.leaveFormMsg.hidden = false;
          }
          return;
        }
        list.forEach((e) => {
          const opt = document.createElement('option');
          opt.value = e.id;
          const dept = e.department ? ` · ${e.department}` : '';
          const desig = e.designation ? ` (${e.designation})` : '';
          opt.textContent = `${e.full_name}${dept}${desig}`;
          sel.appendChild(opt);
        });
      } catch (err) {
        console.warn('buddy list', err.message);
        sel.innerHTML = '<option value="">Could not load buddies</option>';
        if (els.leaveFormMsg) {
          els.leaveFormMsg.textContent = err.message || 'Could not load buddy list';
          els.leaveFormMsg.hidden = false;
        }
      } finally {
        sel.disabled = false;
      }
    }

    function buddyStatusLabel(leave) {
      const name = leave.buddy?.full_name || '—';
      const st = leave.buddy_status || 'None';
      return `${name} (${st})`;
    }

    function isOfficeLeaveEmployee() {
      const dept = String(state.user?.department || '').trim().toLowerCase();
      return dept !== 'site engineer';
    }

    let _leaveTaskPlanLeaveId = null;
    let _leaveTaskPlanBuddyName = '';

    function closeLeaveTaskActionsModal() {
      if (els.leaveTaskActionsModal) els.leaveTaskActionsModal.hidden = true;
      _leaveTaskPlanLeaveId = null;
      if (els.leaveTaskActionsList) els.leaveTaskActionsList.innerHTML = '';
      if (els.leaveTaskActionsMsg) els.leaveTaskActionsMsg.hidden = true;
    }

    async function openLeaveTaskActionsModal(leave) {
      if (!leave?.id || !isOfficeLeaveEmployee()) return false;
      _leaveTaskPlanLeaveId = leave.id;
      _leaveTaskPlanBuddyName = leave.buddy?.full_name || 'your buddy';
      if (els.leaveTaskActionsMsg) els.leaveTaskActionsMsg.hidden = true;
      if (els.leaveTaskActionsList) {
        els.leaveTaskActionsList.innerHTML = '<div class="empty-state">Loading your tasks…</div>';
      }
      if (els.leaveTaskActionsModal) els.leaveTaskActionsModal.hidden = false;
      try {
        const data = await api(`/leaves/${leave.id}/open-tasks`);
        const tasks = data?.tasks || [];
        if (!tasks.length) {
          closeLeaveTaskActionsModal();
          return false;
        }
        if (els.leaveTaskActionsIntro) {
          els.leaveTaskActionsIntro.textContent =
            `Leave ${String(leave.from_date).slice(0, 10)} → ${String(leave.to_date).slice(0, 10)}. ` +
            `Choose a task plan. Choices are queued and take effect only after leave approval, when the leave window begins.`;
        }
        renderLeaveTaskActionsList(tasks, leave);
        return true;
      } catch (err) {
        closeLeaveTaskActionsModal();
        showToast(err.message || 'Could not load tasks for leave planning', 'error');
        return false;
      }
    }

    function renderLeaveTaskActionsList(tasks, leave) {
      const list = els.leaveTaskActionsList;
      if (!list) return;
      list.innerHTML = '';
      const defaultResched = (() => {
        try {
          const d = new Date(String(leave.to_date).slice(0, 10) + 'T12:00:00');
          d.setDate(d.getDate() + 1);
          return d.toISOString().slice(0, 10);
        } catch (_) {
          return String(leave.to_date).slice(0, 10);
        }
      })();

      tasks.forEach((t) => {
        const row = document.createElement('div');
        row.className = 'leave-task-action-row';
        row.dataset.taskId = t.id;
        const canResched = !!t.rescheduling_possible && t.reschedule_status !== 'Pending'
          && !t.reschedule_requested_at
          && t.status !== 'Ticket Raised' && t.verification_status !== 'Pending Verification';
        const proj = t.project?.name ? ` · ${t.project.name}` : '';
        const windowTag = t.in_leave_window
          ? '<span class="pill pill-Pending" style="font-size:10px;margin-left:6px">In leave window</span>'
          : '';
        row.innerHTML = `
          <div class="leave-task-action-head">
            <strong>${escapeHtml(t.description || 'Task')}</strong>${windowTag}
            <div class="cell-muted" style="font-size:0.78rem;margin-top:2px">
              ${escapeHtml(t.status)}${escapeHtml(proj)}
              · due ${escapeHtml(fmtDateOnly(t.target_date) || '—')}
              · ${escapeHtml(t.priority || '')}
            </div>
          </div>
          <div class="leave-task-action-opts">
            <label class="leave-task-opt">
              <input type="radio" name="leave-act-${t.id}" value="buddy" checked />
              Plan for buddy (${escapeHtml(_leaveTaskPlanBuddyName)}) — moves only after buddy Accepts
            </label>
            <label class="leave-task-opt">
              <input type="radio" name="leave-act-${t.id}" value="hold" />
              Keep on hold with me
            </label>
            <label class="leave-task-opt${canResched ? '' : ' is-disabled'}">
              <input type="radio" name="leave-act-${t.id}" value="reschedule" ${canResched ? '' : 'disabled'} />
              Reschedule request
            </label>
            <div class="leave-task-resched-wrap" hidden>
              <label class="filter-label">New target date</label>
              <input type="date" class="leave-task-resched-date" value="${defaultResched}" ${canResched ? '' : 'disabled'} />
            </div>
          </div>
        `;
        const radios = row.querySelectorAll(`input[name="leave-act-${t.id}"]`);
        const wrap = row.querySelector('.leave-task-resched-wrap');
        radios.forEach((r) => {
          r.addEventListener('change', () => {
            if (wrap) wrap.hidden = row.querySelector(`input[name="leave-act-${t.id}"]:checked`)?.value !== 'reschedule';
          });
        });
        list.appendChild(row);
      });
    }

    async function submitLeaveTaskActions() {
      if (!_leaveTaskPlanLeaveId) return;
      const msg = els.leaveTaskActionsMsg;
      if (msg) msg.hidden = true;
      const rows = [...(els.leaveTaskActionsList?.querySelectorAll('.leave-task-action-row') || [])];
      const actions = [];
      for (const row of rows) {
        const taskId = row.dataset.taskId;
        const choice = row.querySelector(`input[name="leave-act-${taskId}"]:checked`)?.value;
        if (!choice) continue;
        if (choice === 'reschedule') {
          const requested_date = row.querySelector('.leave-task-resched-date')?.value;
          if (!requested_date) {
            if (msg) {
              msg.textContent = 'Pick a new date for every reschedule choice';
              msg.hidden = false;
            }
            return;
          }
          actions.push({ task_id: taskId, action: 'reschedule', requested_date });
        } else {
          actions.push({ task_id: taskId, action: choice });
        }
      }
      if (!actions.length) {
        closeLeaveTaskActionsModal();
        return;
      }
      try {
        if (els.submitLeaveTaskActions) els.submitLeaveTaskActions.disabled = true;
        const res = await api(`/leaves/${_leaveTaskPlanLeaveId}/task-actions`, {
          method: 'POST',
          body: { actions },
        });
        const failed = (res.results || []).filter((r) => !r.ok);
        const queued = (res.results || []).filter((r) => r.ok && r.queued).length;
        if (failed.length) {
          showToast(
            `Saved ${res.applied || 0} task plan(s); ${failed.length} failed (e.g. reschedule not allowed)`,
            'error'
          );
        } else if (queued) {
          showToast(
            `Task plans queued ✅ They apply only after leave approval, when the leave window begins`,
            'success'
          );
        } else {
          showToast(`Task plans saved for leave (${res.applied || actions.length}) ✅`, 'success');
        }
        closeLeaveTaskActionsModal();
        if (state.activeView === 'my') loadMyTasks({ quiet: true });
        refreshNavBadges();
      } catch (err) {
        if (msg) {
          msg.textContent = err.message || 'Could not save task plans';
          msg.hidden = false;
        } else showToast(err.message, 'error');
      } finally {
        if (els.submitLeaveTaskActions) els.submitLeaveTaskActions.disabled = false;
      }
    }

    let _leaveBalanceCache = null;
    let _leaveDeficitResolver = null;

    function leaveRequestDays(payload) {
      if (payload?.is_half_day) return 0.5;
      const a = String(payload?.from_date || '').slice(0, 10);
      const b = String(payload?.to_date || payload?.from_date || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(a) || !/^\d{4}-\d{2}-\d{2}$/.test(b)) return null;
      const t0 = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10));
      const t1 = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10));
      if (t1 < t0) return null;
      return Math.round((t1 - t0) / 86400000) + 1;
    }

    function fmtLeaveBalNum(v) {
      if (v == null || Number.isNaN(Number(v))) return '—';
      const n = Number(v);
      if (n > 0) return `+${n}`;
      return String(n);
    }

    function updateLeaveFormBalancePreview() {
      const availEl = document.getElementById('leaveFormBalAvail');
      const reqEl = document.getElementById('leaveFormBalReq');
      const afterEl = document.getElementById('leaveFormBalAfter');
      const warnEl = document.getElementById('leaveFormBalWarn');
      if (!availEl || !reqEl || !afterEl) return;
      const bal = _leaveBalanceCache;
      const payload = {
        from_date: els.leaveFrom?.value,
        to_date: els.leaveTo?.value,
        is_half_day: !!els.leaveHalfDay?.value,
        half_day_period: els.leaveHalfDay?.value || null,
      };
      const req = leaveRequestDays(payload);
      const avail = bal?.available;
      availEl.textContent = fmtLeaveBalNum(avail);
      availEl.style.color = avail < 0 ? '#C2410C' : avail === 0 ? '#6B7280' : '#15803D';
      reqEl.textContent = req == null ? '—' : `${req} day(s)`;
      if (avail == null || req == null) {
        afterEl.textContent = '—';
        afterEl.style.color = '#6B7280';
        if (warnEl) { warnEl.hidden = true; warnEl.textContent = ''; }
        return;
      }
      const after = Math.round((Number(avail) - Number(req)) * 10) / 10;
      afterEl.textContent = fmtLeaveBalNum(after);
      afterEl.style.color = after < 0 ? '#C2410C' : after === 0 ? '#6B7280' : '#15803D';
      const needsWarn = avail < req || avail < 0 || after < 0;
      if (warnEl) {
        if (needsWarn) {
          warnEl.hidden = false;
          warnEl.textContent = after < 0 || avail < 0
            ? `Balance will be in minus (${fmtLeaveBalNum(after)}). Submit pe Yes/No confirm aayega.`
            : `Not enough balance for this request. Submit pe Yes/No confirm aayega.`;
        } else {
          warnEl.hidden = true;
          warnEl.textContent = '';
        }
      }
    }

    function showLeaveDeficitModalEl(modal) {
      if (!modal) return;
      if (modal.parentElement !== document.body) document.body.appendChild(modal);
      modal.removeAttribute('hidden');
      modal.classList.add('is-open');
      modal.setAttribute('aria-hidden', 'false');
      modal.style.display = 'flex';
      modal.style.zIndex = '5100';
    }

    function hideLeaveDeficitModalEl(modal) {
      if (!modal) return;
      modal.classList.remove('is-open');
      modal.setAttribute('aria-hidden', 'true');
      modal.style.display = 'none';
      modal.setAttribute('hidden', '');
    }

    function closeLeaveDeficitModal(answer) {
      hideLeaveDeficitModalEl(document.getElementById('leaveDeficitModal'));
      const resolve = _leaveDeficitResolver;
      _leaveDeficitResolver = null;
      if (resolve) resolve(!!answer);
    }

    function askLeaveDeficitConfirm({ message, available, requested, after }) {
      return new Promise((resolve) => {
        _leaveDeficitResolver = resolve;
        const modal = document.getElementById('leaveDeficitModal');
        const msg = document.getElementById('leaveDeficitMsg');
        const stats = document.getElementById('leaveDeficitStats');
        if (msg) {
          msg.textContent = message || (
            available < 0
              ? `Your leave balance is already in minus (${fmtLeaveBalNum(available)}). Still want to apply?`
              : 'Not enough leave balance. Still want to apply?'
          );
        }
        if (stats) {
          stats.innerHTML = `
            <div><strong>Available now:</strong> <span style="color:${available < 0 ? '#C2410C' : '#15803D'}">${fmtLeaveBalNum(available)}</span></div>
            <div><strong>This request:</strong> ${requested != null ? `${requested} day(s)` : '—'}</div>
            <div><strong>After apply:</strong> <span style="color:${after < 0 ? '#C2410C' : '#15803D'}">${fmtLeaveBalNum(after)}</span>${after < 0 ? ' <em>(minus)</em>' : ''}</div>
          `;
        }
        if (!modal) {
          const ok = confirm(`${message || 'Not enough leave balance. Apply anyway?'}\n\nOK = Yes · Cancel = No`);
          resolve(!!ok);
          return;
        }
        showLeaveDeficitModalEl(modal);
      });
    }

    function showLeaveApplyResultBanner(bal) {
      const el = document.getElementById('leaveApplyResultBanner');
      if (!el || !bal) return;
      const used = bal.total_used_approved ?? 0;
      const pending = bal.total_used_pending ?? 0;
      const rem = bal.available;
      el.hidden = false;
      el.classList.toggle('is-minus', rem < 0);
      el.innerHTML = `Leave applied ✅ · <strong>Used</strong> ${used}${pending ? ` · <strong>Pending</strong> ${pending}` : ''} · <strong>Remaining</strong> <span style="font-size:15px">${fmtLeaveBalNum(rem)}</span>${rem < 0 ? ' (in minus)' : ''}`;
    }

    async function openLeaveModal() {
      els.leaveFormMsg.hidden = true;
      els.leaveForm.reset();
      fillLeaveBuddySelect();
      try {
        _leaveBalanceCache = await api('/leaves/balance');
        renderLeaveBalance(_leaveBalanceCache);
      } catch (_) {
        _leaveBalanceCache = null;
      }
      updateLeaveFormBalancePreview();
      els.leaveModal.hidden = false;
    }
    els.openApplyLeave?.addEventListener('click', openLeaveModal);
    els.closeLeaveModal?.addEventListener('click', () => { els.leaveModal.hidden = true; });
    els.cancelLeaveModal?.addEventListener('click', () => { els.leaveModal.hidden = true; });
    els.closeLeaveTaskActionsModal?.addEventListener('click', closeLeaveTaskActionsModal);
    els.skipLeaveTaskActions?.addEventListener('click', () => {
      closeLeaveTaskActionsModal();
      showToast('Leave submitted — you can still cover tasks later via buddy approval', 'success');
    });
    els.submitLeaveTaskActions?.addEventListener('click', submitLeaveTaskActions);
    ['leave-from', 'leave-to', 'leave-halfday'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', updateLeaveFormBalancePreview);
      document.getElementById(id)?.addEventListener('input', updateLeaveFormBalancePreview);
    });
    els.leaveHalfDay?.addEventListener('change', () => {
      if (els.leaveHalfDay.value) els.leaveTo.value = els.leaveFrom.value;
      els.leaveTo.disabled = !!els.leaveHalfDay.value;
      updateLeaveFormBalancePreview();
    });
    els.leaveFrom?.addEventListener('change', () => {
      if (els.leaveHalfDay?.value) els.leaveTo.value = els.leaveFrom.value;
      updateLeaveFormBalancePreview();
    });
    els.leaveForm?.addEventListener('submit', async (e) => {
      e.preventDefault(); els.leaveFormMsg.hidden = true;
      const buddyId = (els.leaveBuddy || document.getElementById('leave-buddy'))?.value;
      if (!buddyId) {
        els.leaveFormMsg.textContent = 'Please choose a buddy to cover your tasks';
        els.leaveFormMsg.hidden = false;
        return;
      }
      const payload = {
        from_date: els.leaveFrom.value,
        to_date: els.leaveTo.value,
        is_half_day: !!els.leaveHalfDay.value,
        half_day_period: els.leaveHalfDay.value || null,
        reason: els.leaveReason.value.trim(),
        buddy_id: buddyId,
      };
      try {
        const req = leaveRequestDays(payload);
        let bal = _leaveBalanceCache;
        if (!bal) {
          try { bal = await api('/leaves/balance'); _leaveBalanceCache = bal; } catch (_) { /* ignore */ }
        }
        if (bal && req != null) {
          const after = Math.round((Number(bal.available) - Number(req)) * 10) / 10;
          if (bal.available < req || bal.in_deficit || after < 0) {
            const ok = await askLeaveDeficitConfirm({
              message: bal.available < 0 || bal.in_deficit
                ? `Your leave balance is ${fmtLeaveBalNum(bal.available)} (in minus). Still want to apply for ${req} day(s)?`
                : `You have ${fmtLeaveBalNum(bal.available)} leave day(s) left but this request is ${req} day(s). Still want to apply?`,
              available: bal.available,
              requested: req,
              after,
            });
            if (!ok) {
              els.leaveFormMsg.textContent = 'Leave not submitted — not enough balance';
              els.leaveFormMsg.hidden = false;
              return;
            }
            await submitOfficeLeave(payload, true);
            return;
          }
        }
        await submitOfficeLeave(payload, false);
      } catch (err) {
        els.leaveFormMsg.textContent = err.message;
        els.leaveFormMsg.hidden = false;
      }
    });

    /** Office leave WhatsApp message: "This month" = approved leave already taken this month (excludes this request). */
    function buildOfficeLeaveShareMessage(payload, myLeaves) {
      const monthKey = localYmd().slice(0, 7);
      let previousThisMonth = 0;
      (myLeaves || []).forEach((l) => {
        if (String(l.status || '') !== 'Approved') return;
        const from = String(l.from_date || '').slice(0, 10);
        const to = String(l.to_date || '').slice(0, 10);
        if (l.is_half_day) {
          if (from.slice(0, 7) === monthKey) previousThisMonth += 0.5;
          return;
        }
        previousThisMonth += daysInMonth(from, to, monthKey);
      });
      return buildLeaveWhatsAppMessage({
        employeeName: state.user?.full_name || state.user?.username || 'Employee',
        fromDate: payload.from_date,
        toDate: payload.to_date,
        isHalfDay: !!payload.is_half_day,
        halfDayPeriod: payload.half_day_period || '',
        reason: payload.reason,
        thisMonthTotal: previousThisMonth,
      });
    }

    /** Shows the WhatsApp leave message. Resolves when the user closes the modal. */
    function showLeaveShareModal(message) {
      return new Promise((resolve) => {
        const modal = document.getElementById('leaveShareModal');
        if (!modal) return resolve();
        const textEl = document.getElementById('leaveShareText');
        const linkEl = document.getElementById('shareLeaveWhatsapp');
        const copyBtn = document.getElementById('copyLeaveShare');
        const doneBtn = document.getElementById('doneLeaveShare');
        const closeBtn = document.getElementById('closeLeaveShareModal');
        const noteEl = document.getElementById('leaveShareCopyNote');
        textEl.textContent = message;
        linkEl.href = whatsAppShareUrl(message);
        noteEl.hidden = true;
        const finish = () => {
          modal.hidden = true;
          copyBtn.onclick = null;
          doneBtn.onclick = null;
          closeBtn.onclick = null;
          resolve();
        };
        copyBtn.onclick = async () => {
          try {
            await navigator.clipboard.writeText(message);
            noteEl.textContent = 'Copied. Paste it in WhatsApp.';
          } catch {
            noteEl.textContent = 'Could not copy automatically. Select the text above and copy it.';
          }
          noteEl.hidden = false;
        };
        doneBtn.onclick = finish;
        closeBtn.onclick = finish;
        modal.hidden = false;
      });
    }

    async function submitOfficeLeave(payload, acknowledgeNegative) {
      try {
        const created = await api('/leaves', {
          method: 'POST',
          body: { ...payload, acknowledge_negative: !!acknowledgeNegative },
        });
        els.leaveModal.hidden = true;

        let bal = null;
        try { bal = await api('/leaves/balance'); _leaveBalanceCache = bal; } catch (_) { /* ignore */ }
        if (bal) {
          renderLeaveBalance(bal);
          showLeaveApplyResultBanner(bal);
        }
        let myLeaves = [];
        try {
          myLeaves = await api('/leaves/my');
          renderMyLeavesList(myLeaves);
        } catch (_) { /* ignore */ }

        // WhatsApp-ready message; the task-actions / toast step continues after it is closed
        await showLeaveShareModal(buildOfficeLeaveShareMessage(payload, myLeaves));
        if (state.activeView === 'buddyrequests') loadBuddyRequests();
        refreshNavBadges();

        const used = bal?.total_used_approved;
        const pending = bal?.total_used_pending;
        const rem = bal?.available;
        const balLine = bal
          ? ` · Used ${used ?? '—'} · Remaining ${rem == null ? '—' : rem}${pending ? ` · Pending ${pending}` : ''}${rem < 0 ? ' (in minus)' : ''}`
          : '';

        let openedPlan = false;
        if (isOfficeLeaveEmployee()) {
          openedPlan = await openLeaveTaskActionsModal(created);
        }
        if (!openedPlan) {
          const wa = created?._whatsapp;
          const waOk = wa?.ok;
          const waBits = (wa?.stakeholders || [])
            .map((r) => `${r.label}:${r.ok ? 'ok' : (r.reason || 'fail')}`)
            .join(', ');
          showToast(
            waOk
              ? `Leave submitted ✅ WhatsApp: ${waBits || 'sent'}${balLine}`
              : `Leave submitted ✅ but WhatsApp may have failed (${waBits || wa?.buddy?.reason || 'check numbers'})${balLine}`,
            waOk ? 'success' : 'error'
          );
        } else {
          showToast(`Leave submitted — choose open-task actions.${balLine}`, 'success');
        }
        return created;
      } catch (err) {
        if (err.status === 409 || err.data?.error === 'insufficient_leave_balance' || /insufficient_leave_balance|Still want to apply|in minus/i.test(err.message || '')) {
          const d = err.data || {};
          const avail = d.balance?.available;
          const reqDays = d.requested_days ?? leaveRequestDays(payload);
          const after = d.balance_after != null
            ? d.balance_after
            : (avail != null && reqDays != null ? Math.round((avail - reqDays) * 10) / 10 : null);
          const ok = await askLeaveDeficitConfirm({
            message: d.message || err.message,
            available: avail,
            requested: reqDays,
            after,
          });
          if (ok) return submitOfficeLeave(payload, true);
          throw new Error('Leave not submitted — not enough balance');
        }
        throw err;
      }
    }

    __tfReadyFns.push(() => {
      const bindOnce = (id, evt, fn) => {
        const el = document.getElementById(id);
        if (!el || el.dataset.tfLeaveDefBound === '1') return;
        el.dataset.tfLeaveDefBound = '1';
        el.addEventListener(evt, fn);
      };
      bindOnce('closeLeaveDeficitModal', 'click', () => closeLeaveDeficitModal(false));
      bindOnce('leaveDeficitNoBtn', 'click', () => closeLeaveDeficitModal(false));
      bindOnce('leaveDeficitYesBtn', 'click', () => closeLeaveDeficitModal(true));
    });

    function attachBuddyRespondButtons(container, leave) {
      if (!container) return;
      const yesBtn = document.createElement('button');  
      yesBtn.className = 'action-btn action-complete';
      yesBtn.textContent = '✅ Yes, I\'ll cover';
      yesBtn.addEventListener('click', async () => {
        try {
          const res = await api(`/leaves/${leave.id}/buddy-respond`, { method: 'PATCH', body: { accept: true } });
          const n = res.tasks_moved || 0;
          showToast(n ? `${n} task(s) moved to you — due dates unchanged` : 'You accepted buddy cover ✅', 'success');
          loadBuddyRequests();
          refreshNavBadges();
        } catch (err) { showToast(err.message, 'error'); }
      });
      const noBtn = document.createElement('button');
      noBtn.className = 'action-btn action-reject';
      noBtn.textContent = '✕ No';
      noBtn.addEventListener('click', async () => {
        if (!confirm('Decline this buddy request?')) return;
        try {
          await api(`/leaves/${leave.id}/buddy-respond`, { method: 'PATCH', body: { accept: false } });
          showToast('Declined — admin can reassign or change the target date', 'success');
          loadBuddyRequests();
          refreshNavBadges();
        } catch (err) { showToast(err.message, 'error'); }
      });
      container.appendChild(yesBtn);
      container.appendChild(noBtn);
    }

    async function loadBuddyRequests() {
      const wrap = els.buddyRequestsList || document.getElementById('buddyRequestsList');
      const tbody = els.buddyRequestsTableBody || document.getElementById('buddyRequestsTableBody');
      if (!wrap && !tbody) return;
      if (wrap) wrap.innerHTML = '<div class="empty-state">Loading buddy requests…</div>';
      if (tbody) tbody.innerHTML = '<tr><td colspan="5" class="empty-state">Loading buddy requests…</td></tr>';
      try {
        const rows = await api('/leaves/buddy-requests');
        if (!rows.length) {
          if (wrap) wrap.innerHTML = `<div class="empty-state"><span class="emoji">🤝</span>No pending buddy requests</div>`;
          if (tbody) tbody.innerHTML = `<tr><td colspan="5" class="empty-state">No pending buddy requests</td></tr>`;
          return;
        }
        if (wrap) wrap.innerHTML = '';
        if (tbody) tbody.innerHTML = '';
        rows.forEach((leave, idx) => {
          const fromName = leave.user?.full_name || 'Colleague';
          if (wrap) {
            const card = document.createElement('div');
            card.className = 'ticket-card';
            card.innerHTML = `
              <div class="ticket-top">
                <span class="pill pill-Pending">Buddy request</span>
                <div class="row-actions"></div>
              </div>
              <div class="ticket-desc"><strong>${escapeHtml(fromName)}</strong> · ${escapeHtml(leaveDateRangeLabel(leave))}</div>
              <p class="ticket-desc">${escapeHtml(leave.reason || '')}</p>
              <div class="ticket-meta">Say Yes to cover their open tasks due in this window after leave is approved.</div>
            `;
            attachBuddyRespondButtons(card.querySelector('.row-actions'), leave);
            wrap.appendChild(card);
          }
          if (tbody) {
            const tr = document.createElement('tr');
            tr.innerHTML = `
              <td class="col-sr">${idx + 1}</td>
              <td>${escapeHtml(fromName)}</td>
              <td>${escapeHtml(leaveDateRangeLabel(leave))}</td>
              <td>${escapeHtml(leave.reason || '—')}</td>
              <td class="col-actions"><div class="row-actions"></div></td>
            `;
            attachBuddyRespondButtons(tr.querySelector('.row-actions'), leave);
            tbody.appendChild(tr);
          }
        });
      } catch (err) {
        if (wrap) wrap.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
        if (tbody) tbody.innerHTML = `<tr><td colspan="5" class="empty-state">${escapeHtml(err.message)}</td></tr>`;
      }
    }

    async function loadMyLeaves() {
      const hist = document.getElementById('myLeavesHistory');
      if (hist) hist.innerHTML = '<div class="empty-state">Loading your leave requests…</div>';
      if (els.myLeavesList) els.myLeavesList.innerHTML = '';
      if (els.myLeavesTableBody) {
        els.myLeavesTableBody.innerHTML = '<tr><td colspan="7" class="empty-state">Loading your leave requests…</td></tr>';
      }
      try {
        const [leaves, balance] = await Promise.all([
          api('/leaves/my'),
          api('/leaves/balance').catch(() => null),
        ]);
        _myLeaveRows = Array.isArray(leaves) ? leaves : [];
        renderLeaveBalance(balance);
        renderMyLeavesList(_myLeaveRows);
      } catch (err) { showToast(err.message, 'error'); }
    }

    function renderLeaveBalance(bal) {
      const fyEl = document.getElementById('leaveBalFyLabel');
      const subEl = document.getElementById('leaveBalSub');
      const availEl = document.getElementById('leaveBalAvailable');
      const accruedEl = document.getElementById('leaveBalAccrued');
      const usedEl = document.getElementById('leaveBalUsed');
      const pendingEl = document.getElementById('leaveBalPending');
      const list = document.getElementById('leaveBalanceMonthList');
      if (!list) return;
      _leaveBalanceCache = bal || _leaveBalanceCache;

      const setStat = (el, v, { signed = false } = {}) => {
        if (!el) return;
        if (v == null || Number.isNaN(Number(v))) {
          el.textContent = '—';
          el.classList.remove('is-minus', 'is-zero', 'is-ok');
          return;
        }
        const n = Number(v);
        el.textContent = signed && n > 0 ? `+${n}` : String(n);
        el.classList.toggle('is-minus', n < 0);
        el.classList.toggle('is-zero', n === 0);
        el.classList.toggle('is-ok', n > 0);
      };

      if (!bal) {
        if (fyEl) fyEl.textContent = 'Leave balance';
        if (subEl) subEl.textContent = 'Could not load balance';
        setStat(availEl, null);
        setStat(accruedEl, null);
        setStat(usedEl, null);
        setStat(pendingEl, null);
        list.innerHTML = '<tr><td colspan="5" class="empty-state">Balance unavailable</td></tr>';
        return;
      }
      if (fyEl) fyEl.textContent = `Leave balance · ${bal.fy_label || ''}`;
      if (subEl) {
        subEl.textContent = `+${bal.monthly_accrual || 1} leave / month · financial year April → March · unused months carry forward`;
      }
      setStat(accruedEl, bal.total_accrued, { signed: true });
      setStat(usedEl, bal.total_used_approved);
      setStat(pendingEl, bal.total_used_pending);
      setStat(availEl, bal.available, { signed: true });

      const rows = bal.monthly || [];
      list.innerHTML = rows.map((m) => {
        const cls = [m.is_current ? 'is-current' : '', m.is_future ? 'is-future' : ''].filter(Boolean).join(' ');
        const balCls = m.balance_after < 0 ? 'is-minus' : m.balance_after > 0 ? 'is-ok' : '';
        const balTxt = `${m.balance_after > 0 ? '+' : ''}${m.balance_after}`;
        const monthLabel = `${escapeHtml(m.short || m.label || '')}${m.is_current ? ' · now' : ''}`;
        return `<tr class="${cls}">
          <td>${monthLabel}</td>
          <td class="lb-num">${m.accrued ? `+${m.accrued}` : '—'}</td>
          <td class="lb-num">${m.used_approved ? m.used_approved : '—'}</td>
          <td class="lb-num">${m.used_pending ? m.used_pending : '—'}</td>
          <td class="lb-num lb-bal ${balCls}">${balTxt}</td>
        </tr>`;
      }).join('') || '<tr><td colspan="5" class="empty-state">No months</td></tr>';
    }

    async function loadHrRecruitmentMine() {
      const body = document.getElementById('hrRecruitMineBody');
      if (body) body.innerHTML = '<tr><td colspan="5" class="empty-state">Loading…</td></tr>';
      try {
        const data = await api('/hr/recruitments');
        const rows = (data.recruitments || []).filter((r) => {
          if (r.kind === 'requirement' || r.source === 'office_requirement') return true;
          // legacy office rows without kind (not QR candidates)
          if (r.application || r.source === 'public_qr') return false;
          if (r.designation && r.experience_required) return true;
          return false;
        });
        if (!body) return;
        if (!rows.length) {
          body.innerHTML = '<tr><td colspan="5" class="empty-state">No requirements sent yet</td></tr>';
          return;
        }
        body.innerHTML = rows.map((r) => `
          <tr>
            <td>${escapeHtml(r.designation || r.role_applied || r.candidate_name || '—')}</td>
            <td>${escapeHtml(r.experience_required || '—')}</td>
            <td>${escapeHtml(String(r.openings != null ? r.openings : '—'))}</td>
            <td>${escapeHtml(r.status || '')}</td>
            <td>${escapeHtml((r.created_at || '').slice(0, 10))}</td>
          </tr>`).join('');
      } catch (err) {
        if (body) body.innerHTML = `<tr><td colspan="5" class="empty-state">${escapeHtml(err.message)}</td></tr>`;
      }
    }

    function resolveHrRecDesignation() {
      const sel = document.getElementById('hr-rec-designation');
      const custom = document.getElementById('hr-rec-designation-custom');
      const v = sel?.value?.trim() || '';
      if (v === '__custom__' || (custom && !custom.hidden)) {
        return custom?.value?.trim() || '';
      }
      return v;
    }

    function showHrRecCustomDesig(show) {
      const sel = document.getElementById('hr-rec-designation');
      const custom = document.getElementById('hr-rec-designation-custom');
      if (!custom) return;
      custom.hidden = !show;
      if (show) {
        if (sel) sel.value = '__custom__';
        custom.required = true;
        custom.focus();
      } else {
        custom.required = false;
        custom.value = '';
        if (sel && sel.value === '__custom__') sel.value = 'Site Engineer';
      }
    }

    document.getElementById('hr-rec-desig-plus')?.addEventListener('click', () => {
      const custom = document.getElementById('hr-rec-designation-custom');
      showHrRecCustomDesig(!!custom?.hidden);
    });
    document.getElementById('hr-rec-designation')?.addEventListener('change', (e) => {
      showHrRecCustomDesig(e.target.value === '__custom__');
    });

    document.getElementById('hrRecruitForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = document.getElementById('hrRecruitMsg');
      if (msg) { msg.hidden = true; msg.textContent = ''; }
      const designation = resolveHrRecDesignation();
      const experience = document.getElementById('hr-rec-experience')?.value?.trim();
      const openingsRaw = document.getElementById('hr-rec-openings')?.value;
      const openings = Math.max(1, Math.min(50, parseInt(openingsRaw, 10) || 1));
      if (!designation || !experience) {
        if (msg) { msg.textContent = 'Designation and experience are required'; msg.hidden = false; }
        return;
      }
      try {
        // JSON (not FormData) — reliable on Vercel; no CV file on requirement form
        await api('/hr/recruitments', {
          method: 'POST',
          body: {
            kind: 'requirement',
            designation,
            role_applied: designation,
            experience_required: experience,
            openings,
            department: document.getElementById('hr-rec-department')?.value?.trim() || '',
            location: document.getElementById('hr-rec-location')?.value?.trim() || '',
            skills: document.getElementById('hr-rec-skills')?.value?.trim() || '',
            urgency: document.getElementById('hr-rec-urgency')?.value || 'Normal',
            notes: document.getElementById('hr-rec-notes')?.value?.trim() || '',
          },
        });
        e.target.reset();
        showHrRecCustomDesig(false);
        const openingsEl = document.getElementById('hr-rec-openings');
        if (openingsEl) openingsEl.value = '1';
        const urg = document.getElementById('hr-rec-urgency');
        if (urg) urg.value = 'Normal';
        const desigSel = document.getElementById('hr-rec-designation');
        if (desigSel) desigSel.value = 'Site Engineer';
        showToast('Requirement sent to HR', 'success');
        loadHrRecruitmentMine();
      } catch (err) {
        if (msg) { msg.textContent = err.message; msg.hidden = false; }
        else showToast(err.message, 'error');
      }
    });

    function leavePillClass(status) {
      if (status === 'Approved') return 'pill-Completed';
      if (status === 'Rejected') return 'pill-Rejected';
      return 'pill-Pending';
    }

    function canCancelLeave(leave) {
      const status = String(leave?.status || '').toLowerCase();
      return status === 'pending' || (
        status === 'approved' && !leaveTaskWindowHasStarted(leave)
      );
    }

    function leaveDateRangeLabel(leave) {
      const from = fmtDateOnly(leave.from_date);
      const to = fmtDateOnly(leave.to_date);
      const range = leave.from_date === leave.to_date ? from : `${from} → ${to}`;
      if (!leave.is_half_day) return range;
      const period = leave.half_day_period === 'first_half'
        ? '1st Half'
        : leave.half_day_period === 'second_half'
          ? '2nd Half'
          : 'Half day';
      return `${range} (${period})`;
    }

    function leaveMonthKey(leave) {
      const s = String(leave?.from_date || leave?.created_at || '').slice(0, 7);
      return /^\d{4}-\d{2}$/.test(s) ? s : 'unknown';
    }

    function leaveMonthTitle(key) {
      if (!/^\d{4}-\d{2}$/.test(key)) return 'Other';
      const [y, m] = key.split('-').map(Number);
      const d = new Date(y, m - 1, 1);
      return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    }

    function renderMyLeavesList(leaves) {
      const hist = document.getElementById('myLeavesHistory');
      if (!leaves.length) {
        if (hist) hist.innerHTML = `<div class="empty-state"><span class="emoji">🌴</span>No leave requests yet</div>`;
        if (els.myLeavesList) els.myLeavesList.innerHTML = '';
        if (els.myLeavesTableBody) els.myLeavesTableBody.innerHTML = '';
        return;
      }

      const groups = new Map();
      leaves.forEach((leave) => {
        const key = leaveMonthKey(leave);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(leave);
      });
      const keys = [...groups.keys()].sort((a, b) => b.localeCompare(a));

      if (hist) {
        hist.innerHTML = '';
        keys.forEach((key) => {
          const block = document.createElement('div');
          block.className = 'leave-hist-month-block';
          block.innerHTML = `<div class="leave-hist-month-label">${escapeHtml(leaveMonthTitle(key))}</div>`;

          groups.get(key).forEach((leave) => {
            const card = document.createElement('div');
            card.className = 'leave-hist-card';
            card.innerHTML = `
              <div class="leave-hist-card-top">
                <div class="leave-hist-dates">${escapeHtml(leaveDateRangeLabel(leave))}</div>
                <span class="pill ${leavePillClass(leave.status)}">${escapeHtml(leave.status)}</span>
              </div>
              <p class="leave-hist-reason">${escapeHtml(leave.reason || '—')}</p>
              <div class="leave-hist-meta">
                <span>Buddy: <strong>${escapeHtml(buddyStatusLabel(leave))}</strong></span>
                <span>Applied: <strong>${escapeHtml(fmtDate(leave.created_at))}</strong></span>
                ${leave.decision_note ? `<span>Note: <strong>${escapeHtml(leave.decision_note)}</strong></span>` : ''}
              </div>
              <div class="leave-hist-actions"></div>
            `;
            const actions = card.querySelector('.leave-hist-actions');
            if (canCancelLeave(leave) && actions) {
              const cancelBtn = document.createElement('button');
              cancelBtn.className = 'action-btn action-reject';
              cancelBtn.textContent = '✕ Cancel';
              cancelBtn.addEventListener('click', async (ev) => {
                ev.stopPropagation();
                if (!confirm('Cancel this leave request?')) return;
                try {
                  await api(`/leaves/${leave.id}`, { method: 'DELETE' });
                  showToast('Leave request cancelled', 'success');
                  loadMyLeaves();
                } catch (err) { showToast(err.message, 'error'); }
              });
              actions.appendChild(cancelBtn);
            }
            block.appendChild(card);
          });
          hist.appendChild(block);
        });
      }

      if (els.myLeavesList) els.myLeavesList.innerHTML = '';
      if (els.myLeavesTableBody) els.myLeavesTableBody.innerHTML = '';
    }

    // ─── Leave: approvals (admin) ──────────────────────────────────────────────────
    async function loadLeaveApprovals() {
      els.leaveApprovalsList.innerHTML = '<div class="empty-state">Loading leave requests…</div>';
      if (els.leaveApprovalsTableBody) {
        els.leaveApprovalsTableBody.innerHTML = '<tr><td colspan="6" class="empty-state">Loading leave requests…</td></tr>';
      }
      try {
        const status = els.leaveApprovalsStatusFilter.value;
        const leaves = await api(`/leaves/all${status ? `?status=${encodeURIComponent(status)}` : ''}`);
        renderLeaveApprovalsList(leaves);
      } catch (err) { showToast(err.message, 'error'); }
    }
    els.leaveApprovalsStatusFilter?.addEventListener('change', loadLeaveApprovals);

    function renderLeaveApprovalsList(leaves) {
      if (!leaves.length) {
        if (els.leaveApprovalsList) {
          els.leaveApprovalsList.innerHTML = `<div class="empty-state"><span class="emoji">🗒️</span>No leave requests found</div>`;
        }
        if (els.leaveApprovalsTableBody) {
          els.leaveApprovalsTableBody.innerHTML = `<tr><td colspan="6" class="empty-state">No leave requests found</td></tr>`;
        }
        return;
      }
      if (els.leaveApprovalsList) els.leaveApprovalsList.innerHTML = '';
      if (els.leaveApprovalsTableBody) els.leaveApprovalsTableBody.innerHTML = '';

      leaves.forEach((leave, idx) => {
        const empName = leave.user?.full_name ?? '—';
        const card = document.createElement('div');
        card.className = 'ticket-card';
        card.innerHTML = `
          <div class="ticket-top">
            <span class="pill ${leavePillClass(leave.status)}">${leave.status}</span>
            <div class="row-actions"></div>
          </div>
          <div class="ticket-desc"><strong>${escapeHtml(empName)}</strong> · ${escapeHtml(leaveDateRangeLabel(leave))}</div>
          <p class="ticket-desc">${escapeHtml(leave.reason)}</p>
          <div class="ticket-meta">Buddy: <strong>${escapeHtml(buddyStatusLabel(leave))}</strong></div>
          ${leave.decision_note ? `<div class="ticket-meta">Decision note: ${escapeHtml(leave.decision_note)}</div>` : ''}
          <div class="ticket-meta">
            Applied ${fmtDate(leave.created_at)}
            ${leave.decided_at ? ` · Decided by <strong>${escapeHtml(leave.decided_by_user?.full_name ?? '—')}</strong> on ${fmtDate(leave.decided_at)}` : ''}
          </div>
        `;
        if (leave.status === 'Pending') {
          const actionsCell = card.querySelector('.row-actions');
          const approveBtn = document.createElement('button');
          approveBtn.className = 'action-btn action-complete';
          approveBtn.textContent = '✅ Approve';
          approveBtn.addEventListener('click', async () => {
            try {
              const res = await api(`/leaves/${leave.id}/approve`, { method: 'PATCH' });
              const n = res.tasks_transferred || 0;
              const timerErrors = res.verification_timer_errors || [];
              const actionErrors = res.leave_task_action_errors || [];
              const timerNotice = timerErrors.length
                ? ` · ${timerErrors.length} verification timer(s) could not be paused`
                : res.verification_timers_paused
                  ? ` · ${res.verification_timers_paused} verification timer(s) paused`
                  : '';
              const actionNotice = actionErrors.length
                ? ` · ${actionErrors.length} leave task action(s) could not be scheduled`
                : res.leave_task_actions_scheduled
                  ? ` · ${res.leave_task_actions_scheduled} task hold(s) scheduled for leave dates`
                  : '';
              const toastType = timerErrors.length || actionErrors.length ? 'error' : 'success';
              if (res.cover_needed) {
                showToast(`Leave approved — buddy declined; resolve task cover in the popup${timerNotice}${actionNotice}`, toastType);
                checkLeaveCoverAlerts();
              } else if (n) {
                showToast(`Leave approved — ${n} task(s) moved to buddy ✅${timerNotice}${actionNotice}`, toastType);
              } else {
                showToast(`Leave approved ✅ Task plans apply when the leave window starts${timerNotice}${actionNotice}`, toastType);
              }
              loadLeaveApprovals();
            } catch (err) { showToast(err.message, 'error'); }
          });
          const rejectBtn = document.createElement('button');
          rejectBtn.className = 'action-btn action-reject';
          rejectBtn.textContent = '✕ Reject';
          rejectBtn.addEventListener('click', () => openRejectLeaveModal(leave.id));
          actionsCell.appendChild(approveBtn);
          actionsCell.appendChild(rejectBtn);
        }
        els.leaveApprovalsList?.appendChild(card);

        if (els.leaveApprovalsTableBody) {
          const tr = document.createElement('tr');
          tr.innerHTML = `
            <td class="col-sr">${idx + 1}</td>
            <td>${escapeHtml(empName)}</td>
            <td>${escapeHtml(leaveDateRangeLabel(leave))}</td>
            <td>
              <div class="cell-primary">${escapeHtml(leave.reason)}</div>
              ${leave.decision_note ? `<div class="cell-muted">${escapeHtml(leave.decision_note)}</div>` : ''}
            </td>
            <td>${escapeHtml(buddyStatusLabel(leave))}</td>
            <td class="col-status"><span class="pill ${leavePillClass(leave.status)}">${leave.status}</span></td>
            <td class="col-actions"><div class="row-actions"></div></td>
          `;
          const rowActions = tr.querySelector('.row-actions');
          if (leave.status === 'Pending') {
            const approveBtn = document.createElement('button');
            approveBtn.className = 'action-btn action-complete';
            approveBtn.textContent = '✅ Approve';
            approveBtn.addEventListener('click', async () => {
              try {
                const res = await api(`/leaves/${leave.id}/approve`, { method: 'PATCH' });
                const n = res.tasks_transferred || 0;
                const timerErrors = res.verification_timer_errors || [];
                const actionErrors = res.leave_task_action_errors || [];
                const timerNotice = timerErrors.length
                  ? ` · ${timerErrors.length} verification timer(s) could not be paused`
                  : res.verification_timers_paused
                    ? ` · ${res.verification_timers_paused} verification timer(s) paused`
                    : '';
                const actionNotice = actionErrors.length
                  ? ` · ${actionErrors.length} leave task action(s) could not be scheduled`
                  : res.leave_task_actions_scheduled
                    ? ` · ${res.leave_task_actions_scheduled} task hold(s) scheduled for leave dates`
                    : '';
                const toastType = timerErrors.length || actionErrors.length ? 'error' : 'success';
                if (res.cover_needed) {
                  showToast(`Leave approved — buddy declined; resolve task cover in the popup${timerNotice}${actionNotice}`, toastType);
                  checkLeaveCoverAlerts();
                } else if (n) {
                  showToast(`Leave approved — ${n} task(s) moved to buddy ✅${timerNotice}${actionNotice}`, toastType);
                } else {
                  showToast(`Leave approved ✅ Task plans apply when the leave window starts${timerNotice}${actionNotice}`, toastType);
                }
                loadLeaveApprovals();
              } catch (err) { showToast(err.message, 'error'); }
            });
            const rejectBtn = document.createElement('button');
            rejectBtn.className = 'action-btn action-reject';
            rejectBtn.textContent = '✕ Reject';
            rejectBtn.addEventListener('click', () => openRejectLeaveModal(leave.id));
            rowActions.appendChild(approveBtn);
            rowActions.appendChild(rejectBtn);
          } else {
            rowActions.textContent = '—';
          }
          els.leaveApprovalsTableBody.appendChild(tr);
        }
      });
    }

    // ─── Leave cover alerts (buddy declined, leave approved) ─────────────────────
    let _leaveCoverItems = [];
    async function checkLeaveCoverAlerts() {
      try {
        const items = await api('/leaves/unresolved-covers');
        _leaveCoverItems = Array.isArray(items) ? items : [];
        if (!_leaveCoverItems.length) {
          if (els.leaveCoverModal) els.leaveCoverModal.hidden = true;
          return;
        }
        renderLeaveCoverModal(_leaveCoverItems);
      } catch (err) {
        console.warn('Leave cover check:', err.message);
      }
    }

    function renderLeaveCoverModal(items) {
      if (!els.leaveCoverModal || !els.leaveCoverList) return;
      els.leaveCoverFormMsg.hidden = true;
      els.leaveCoverList.innerHTML = '';
      items.forEach((item, idx) => {
        const leave = item.leave || {};
        const name = item.applicant?.full_name || 'Employee';
        const block = document.createElement('div');
        block.className = 'ticket-card';
        block.style.marginBottom = '12px';
        const taskLines = (item.tasks || [])
          .map((t) => `<li>${escapeHtml((t.description || 'Task').slice(0, 120))} · ${escapeHtml(String(t.target_date || '').slice(0, 10))}</li>`)
          .join('');
        const assigneeOpts = sortByLabel(item.assignees || [], 'full_name')
          .map((u) => `<option value="${u.id}">${escapeHtml(u.full_name)}</option>`)
          .join('');
        block.innerHTML = `
          <div class="ticket-desc"><strong>${escapeHtml(name)}</strong> · ${escapeHtml(leaveDateRangeLabel(leave))}</div>
          <div class="ticket-meta">Buddy: <strong>${escapeHtml(item.buddy?.full_name || '—')}</strong> (declined)</div>
          <ul style="margin:8px 0;padding-left:18px;">${taskLines || '<li>No open tasks in leave window</li>'}</ul>
          <div class="field">
            <label>Reassign tasks to</label>
            <select class="leave-cover-assignee" data-idx="${idx}">
              <option value="">Select employee…</option>
              ${assigneeOpts}
            </select>
          </div>
          <div class="field">
            <label>Or change target date</label>
            <input type="date" class="leave-cover-date" data-idx="${idx}" />
          </div>
          <div class="row-actions" style="margin-top:8px;gap:8px;display:flex;flex-wrap:wrap;"></div>
        `;
        const actions = block.querySelector('.row-actions');
        const transferBtn = document.createElement('button');
        transferBtn.type = 'button';
        transferBtn.className = 'action-btn action-complete';
        transferBtn.textContent = 'Reassign tasks';
        transferBtn.addEventListener('click', async () => {
          const sel = block.querySelector('.leave-cover-assignee');
          const assignee_id = sel?.value;
          if (!assignee_id) {
            els.leaveCoverFormMsg.textContent = 'Select an employee to transfer to';
            els.leaveCoverFormMsg.hidden = false;
            return;
          }
          try {
            const res = await api(`/leaves/${leave.id}/resolve-cover`, {
              method: 'POST',
              body: { action: 'reassign', assignee_id },
            });
            showToast(`Transferred ${res.updated || 0} task(s)`, 'success');
            checkLeaveCoverAlerts();
          } catch (err) {
            els.leaveCoverFormMsg.textContent = err.message;
            els.leaveCoverFormMsg.hidden = false;
          }
        });
        const reschedBtn = document.createElement('button');
        reschedBtn.type = 'button';
        reschedBtn.className = 'action-btn';
        reschedBtn.textContent = 'Change target date';
        reschedBtn.addEventListener('click', async () => {
          const dateEl = block.querySelector('.leave-cover-date');
          const target_date = dateEl?.value;
          if (!target_date) {
            els.leaveCoverFormMsg.textContent = 'Pick a new target date';
            els.leaveCoverFormMsg.hidden = false;
            return;
          }
          try {
            const res = await api(`/leaves/${leave.id}/resolve-cover`, {
              method: 'POST',
              body: { action: 'reschedule', target_date },
            });
            showToast(`Rescheduled ${res.updated || 0} task(s)`, 'success');
            checkLeaveCoverAlerts();
          } catch (err) {
            els.leaveCoverFormMsg.textContent = err.message;
            els.leaveCoverFormMsg.hidden = false;
          }
        });
        actions.appendChild(transferBtn);
        actions.appendChild(reschedBtn);
        els.leaveCoverList.appendChild(block);
      });
      els.leaveCoverModal.hidden = false;
    }

    els.closeLeaveCoverModal?.addEventListener('click', () => {
      if (els.leaveCoverModal) els.leaveCoverModal.hidden = true;
    });
    els.laterLeaveCoverModal?.addEventListener('click', () => {
      if (els.leaveCoverModal) els.leaveCoverModal.hidden = true;
      showToast('Reminder will show again next time you open TaskFlow', '');
    });

    function openRejectLeaveModal(leaveId) {
      state.pendingLeaveId = leaveId;
      els.rejectLeaveFormMsg.hidden = true;
      els.rejectLeaveReason.value = '';
      els.rejectLeaveModal.hidden = false;
    }
    els.closeRejectLeaveModal?.addEventListener('click', () => { els.rejectLeaveModal.hidden = true; });
    els.cancelRejectLeaveModal?.addEventListener('click', () => { els.rejectLeaveModal.hidden = true; });
    els.rejectLeaveForm?.addEventListener('submit', async (e) => {
      e.preventDefault(); els.rejectLeaveFormMsg.hidden = true;
      try {
        await api(`/leaves/${state.pendingLeaveId}/reject`, {
          method: 'PATCH',
          body: { reason: els.rejectLeaveReason.value.trim() }
        });
        showToast('Leave rejected', 'success');
        els.rejectLeaveModal.hidden = true;
        loadLeaveApprovals();
      } catch (err) { els.rejectLeaveFormMsg.textContent = err.message; els.rejectLeaveFormMsg.hidden = false; }
    });

    // ─── Manage Employees ─────────────────────────────────────────────────────────
    function isClientUserRow(u) {
      const role = String(u?.role || '').toLowerCase().trim();
      const dept = String(u?.department || '').toLowerCase().trim();
      const des = String(u?.designation || '').toLowerCase().trim();
      return role === 'client' || dept === 'client' || des === 'client';
    }

    let employeesCache = [];
    let sitesCache = [];
    let clientsCache = [];

    async function loadEmployees() {
      els.employeesTableBody.innerHTML = `<tr><td colspan="9" class="empty-state">Loading employees…</td></tr>`;
      els.employeesCards.innerHTML = `<div class="empty-state">Loading employees…</div>`;
      try {
        const all = await api('/employees');
        // Clients belong only in Manage clients — never here
        employeesCache = sortByLabel((all || []).filter((e) => !isClientUserRow(e)), 'full_name');
        fillEmpDepartmentFilter(employeesCache);
        applyEmployeesFilter();
      } catch (err) { showToast(err.message, 'error'); }
    }

    function fillEmpDepartmentFilter(employees) {
      const sel = els.empFilterDepartment;
      if (!sel) return;
      const prev = sel.value;
      const depts = [...new Set((employees || []).map((e) => e.department).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
      sel.innerHTML = '<option value="">All departments</option>';
      depts.forEach((d) => {
        const opt = document.createElement('option');
        opt.value = d;
        opt.textContent = d;
        sel.appendChild(opt);
      });
      if (prev && depts.includes(prev)) sel.value = prev;
    }

    function getFilteredEmployees() {
      const q = (els.empFilterQ?.value || '').trim().toLowerCase();
      const dept = els.empFilterDepartment?.value || '';
      const status = els.empFilterStatus?.value || '';
      return employeesCache.filter((emp) => {
        if (dept && String(emp.department || '') !== dept) return false;
        if (status === 'active' && !emp.is_active) return false;
        if (status === 'inactive' && emp.is_active) return false;
        if (q) {
          const hay = [
            emp.full_name, emp.username, emp.department, emp.designation,
            emp.role, emp.reporting_head?.full_name, emp.site_name, ...(parseEmployeeSites(emp))
          ].map((x) => String(x || '').toLowerCase()).join(' ');
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    }

    function applyEmployeesFilter() {
      const filtered = getFilteredEmployees();
      renderEmployeesTable(filtered);
      renderEmployeesCards(filtered);
      if (els.empFilterCount) {
        const active = !!(els.empFilterQ?.value?.trim() || els.empFilterDepartment?.value || els.empFilterStatus?.value);
        if (active) {
          els.empFilterCount.hidden = false;
          els.empFilterCount.textContent = `Showing ${filtered.length} of ${employeesCache.length} employees`;
        } else {
          els.empFilterCount.hidden = true;
        }
      }
    }

    function clearEmployeesFilter() {
      if (els.empFilterQ) els.empFilterQ.value = '';
      if (els.empFilterDepartment) els.empFilterDepartment.value = '';
      if (els.empFilterStatus) els.empFilterStatus.value = '';
      applyEmployeesFilter();
    }

    function renderEmployeesTable(employees) {
      if (!employees.length) {
        const emptyMsg = employeesCache.length ? 'No matching employees' : 'No employees yet';
        els.employeesTableBody.innerHTML = `<tr><td colspan="9" class="empty-state">${emptyMsg}</td></tr>`;
        return;
      }
      els.employeesTableBody.innerHTML = '';
      employees.forEach((emp) => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td><strong style="font-weight:600">${escapeHtml(emp.full_name)}</strong></td>
          <td>${escapeHtml(emp.department ?? '—')}</td>
          <td>${escapeHtml(emp.designation ?? '—')}</td>
          <td>${escapeHtml(emp.reporting_head?.full_name ?? '—')}</td>
          <td><span class="role-pill ${emp.role}">${emp.role}</span></td>
          <td style="font-family:var(--font-mono);font-size:0.8rem">${escapeHtml(emp.username)}</td>
          <td></td><td></td><td class="row-actions"></td>
        `;
        const statusCell = tr.children[6];
        const statusBtn = document.createElement('button');
        statusBtn.className = `status-toggle ${emp.is_active ? 'active' : 'inactive'}`;
        statusBtn.textContent = emp.is_active ? 'Active' : 'Inactive';
        statusBtn.addEventListener('click', () => toggleEmployeeStatus(emp));
        statusCell.appendChild(statusBtn);

        const verifierCell = tr.children[7];
        const verifierBtn = document.createElement('button');
        verifierBtn.className = `status-toggle ${emp.can_verify ? 'active' : 'inactive'}`;
        verifierBtn.textContent = emp.can_verify ? 'Yes' : 'No';
        verifierBtn.addEventListener('click', () => toggleEmployeeVerifier(emp));
        verifierCell.appendChild(verifierBtn);

        const actionsCell = tr.children[8];
        const editBtn = document.createElement('button');
        editBtn.className = 'action-btn action-start';
        editBtn.textContent = '✏️ Edit';
        editBtn.addEventListener('click', () => openEditEmployeeModal(emp));
        actionsCell.appendChild(editBtn);

        const resetBtn = document.createElement('button');
        resetBtn.className = 'action-btn action-start';
        resetBtn.textContent = '🔑 Reset password';
        resetBtn.addEventListener('click', () => resetEmployeePassword(emp));
        actionsCell.appendChild(resetBtn);

        els.employeesTableBody.appendChild(tr);
      });
    }

    // renders the "Manage employees" view as cards (shown on mobile)
    function renderEmployeesCards(employees) {
      if (!employees.length) {
        const emptyMsg = employeesCache.length ? 'No matching employees' : 'No employees yet';
        els.employeesCards.innerHTML = `<div class="empty-state"><span class="emoji">👥</span>${emptyMsg}</div>`;
        return;
      }
      els.employeesCards.innerHTML = '';
      employees.forEach((emp) => {
        const card = document.createElement('div');
        card.className = 'employee-card';
        card.innerHTML = `
          <div class="employee-card-top">
            <div>
              <strong>${escapeHtml(emp.full_name)}</strong>
              <span class="employee-card-meta">${escapeHtml(emp.designation ?? '—')} · ${escapeHtml(emp.department ?? '—')}</span>
            </div>
            <span class="role-pill ${emp.role}">${emp.role}</span>
          </div>
          <div class="employee-card-row">
            <span class="employee-card-label">Username</span>
            <span class="employee-card-value mono">${escapeHtml(emp.username)}</span>
          </div>
          <div class="employee-card-row">
            <span class="employee-card-label">Reporting Head</span>
            <span class="employee-card-value">${escapeHtml(emp.reporting_head?.full_name ?? '—')}</span>
          </div>
          <div class="employee-card-toggles"></div>
          <div class="employee-card-actions"></div>
        `;

        const togglesEl = card.querySelector('.employee-card-toggles');
        const statusBtn = document.createElement('button');
        statusBtn.className = `status-toggle ${emp.is_active ? 'active' : 'inactive'}`;
        statusBtn.textContent = emp.is_active ? 'Active' : 'Inactive';
        statusBtn.addEventListener('click', () => toggleEmployeeStatus(emp));
        togglesEl.appendChild(statusBtn);

        const verifierBtn = document.createElement('button');
        verifierBtn.className = `status-toggle ${emp.can_verify ? 'active' : 'inactive'}`;
        verifierBtn.textContent = emp.can_verify ? 'Verifier: Yes' : 'Verifier: No';
        verifierBtn.addEventListener('click', () => toggleEmployeeVerifier(emp));
        togglesEl.appendChild(verifierBtn);

        const actionsEl = card.querySelector('.employee-card-actions');
        const editBtn = document.createElement('button');
        editBtn.className = 'action-btn action-start';
        editBtn.textContent = '✏️ Edit';
        editBtn.addEventListener('click', () => openEditEmployeeModal(emp));
        actionsEl.appendChild(editBtn);

        const resetBtn = document.createElement('button');
        resetBtn.className = 'action-btn action-start';
        resetBtn.textContent = '🔑 Reset password';
        resetBtn.addEventListener('click', () => resetEmployeePassword(emp));
        actionsEl.appendChild(resetBtn);

        els.employeesCards.appendChild(card);
      });
    }

    els.empFilterQ?.addEventListener('input', applyEmployeesFilter);
    els.empFilterDepartment?.addEventListener('change', applyEmployeesFilter);
    els.empFilterStatus?.addEventListener('change', applyEmployeesFilter);
    els.clearEmpFilters?.addEventListener('click', clearEmployeesFilter);

    async function toggleEmployeeStatus(emp) {
      try {
        const nextActive = !emp.is_active;
        await api(`/employees/${emp.id}`, { method: 'PATCH', body: { is_active: nextActive } });
        emp.is_active = nextActive;
        applyEmployeesFilter();
        refreshEmployeeDropdowns();
        showToast(`${emp.full_name} marked ${nextActive ? 'active' : 'inactive'} ✅`, 'success');
      } catch (err) { showToast(err.message, 'error'); }
    }
    async function toggleEmployeeVerifier(emp) {
      try {
        await api(`/employees/${emp.id}`, { method: 'PATCH', body: { can_verify: !emp.can_verify } });
        showToast(`${emp.full_name} ${!emp.can_verify ? 'can now verify tasks' : 'is no longer a verifier'} ✅`, 'success');
        loadEmployees();
      } catch (err) { showToast(err.message, 'error'); }
    }
    async function resetEmployeePassword(emp) {
      if (!confirm(`Reset password for ${emp.full_name}?`)) return;
      try {
        const { generated_password } = await api(`/employees/${emp.id}/reset-password`, { method: 'POST' });
        showCredsModal(emp.username, generated_password, {
          title: 'Password reset ✅',
          note: 'Share the new password with them — it won’t be shown again.',
        });
      } catch (err) { showToast(err.message, 'error'); }
    }

    // ─── Department / designation dropdowns (shared by add + edit employee) ─
    let employeeLookups = { departments: [], designations: [] };

    async function loadEmployeeLookups() {
      const [departments, designations] = await Promise.all([
        api('/master/departments'),
        api('/master/designations'),
      ]);
      employeeLookups = {
        departments: sortByLabel(departments),
        designations: sortByLabel(designations),
      };
    }

    // Fills a select with names; keeps the current value (or `current`) even if it isn't in the list yet.
    function fillNameSelect(select, names, { placeholder, current } = {}) {
      if (!select) return;
      const value = current ?? select.value ?? '';
      const list = [...new Set([...names, value].map((n) => String(n || '').trim()).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
      select.innerHTML = '';
      select.appendChild(new Option(placeholder, ''));
      list.forEach((n) => select.appendChild(new Option(n, n)));
      select.value = value;
    }

    function renderEmployeeLookups({ department, designation } = {}) {
      const depts = employeeLookups.departments.map((d) => d.name);
      const desigs = employeeLookups.designations.map((d) => d.name);
      const addDesig = document.getElementById('emp-designation');
      fillNameSelect(els.empDepartment, depts, { placeholder: 'Select department' });
      fillNameSelect(addDesig, desigs, { placeholder: 'Select designation' });
      fillNameSelect(els.editEmpDepartment, depts, { placeholder: 'Select department', current: department });
      fillNameSelect(els.editEmpDesignation, desigs, { placeholder: 'Select designation', current: designation });
    }

    function hideLookupAddRows(ids) {
      ids.forEach((id) => {
        const row = document.getElementById(id);
        if (row) row.hidden = true;
      });
    }

    // "+ Add" row: saves a new department/designation, refreshes the lists and selects it.
    function wireLookupAdd({ btnId, rowId, inputId, saveId, endpoint, listKey, label, selectEl }) {
      document.getElementById(btnId)?.addEventListener('click', () => toggleInlineAdd(rowId));
      document.getElementById(saveId)?.addEventListener('click', async () => {
        const input = document.getElementById(inputId);
        const name = (input?.value || '').trim();
        if (!name) return showToast(`Enter a ${label} name`, 'error');
        try {
          const created = await api(endpoint, { method: 'POST', body: { name } });
          await loadEmployeeLookups();
          renderEmployeeLookups();
          const select = selectEl();
          if (select) select.value = created.name;
          if (input) input.value = '';
          hideLookupAddRows([rowId]);
          showToast(`${label[0].toUpperCase()}${label.slice(1)} added`, 'success');
        } catch (err) { showToast(err.message, 'error'); }
      });
    }

    wireLookupAdd({
      btnId: 'emp-add-dept-btn', rowId: 'emp-add-dept-row', inputId: 'emp-new-dept', saveId: 'emp-save-dept',
      endpoint: '/master/departments', listKey: 'departments', label: 'department', selectEl: () => els.empDepartment,
    });
    wireLookupAdd({
      btnId: 'emp-add-desig-btn', rowId: 'emp-add-desig-row', inputId: 'emp-new-desig', saveId: 'emp-save-desig',
      endpoint: '/master/designations', listKey: 'designations', label: 'designation', selectEl: () => document.getElementById('emp-designation'),
    });
    wireLookupAdd({
      btnId: 'edit-emp-add-dept-btn', rowId: 'edit-emp-add-dept-row', inputId: 'edit-emp-new-dept', saveId: 'edit-emp-save-dept',
      endpoint: '/master/departments', listKey: 'departments', label: 'department', selectEl: () => els.editEmpDepartment,
    });
    wireLookupAdd({
      btnId: 'edit-emp-add-desig-btn', rowId: 'edit-emp-add-desig-row', inputId: 'edit-emp-new-desig', saveId: 'edit-emp-save-desig',
      endpoint: '/master/designations', listKey: 'designations', label: 'designation', selectEl: () => els.editEmpDesignation,
    });

    els.openAddEmployee?.addEventListener('click', async () => {
      els.employeeForm.reset(); els.employeeFormMsg.hidden = true;
      hideLookupAddRows(['emp-add-dept-row', 'emp-add-desig-row']);
      renderEmployeeLookups({ department: '', designation: '' });
      try {
        await loadEmployeeLookups();
        renderEmployeeLookups({ department: '', designation: '' });
      } catch (err) {
        els.employeeFormMsg.textContent = `Could not load departments/designations: ${err.message}`;
        els.employeeFormMsg.hidden = false;
      }
      fillSiteMultiSelect(els.empSite || document.getElementById('emp-site'), state.master.projects || [], []);
      els.employeeModal.hidden = false;
    });
    els.closeEmployeeModal?.addEventListener('click', () => { closeSiteMultiSelects(); els.employeeModal.hidden = true; });
    els.cancelEmployeeModal?.addEventListener('click', () => { closeSiteMultiSelects(); els.employeeModal.hidden = true; });
    els.employeeForm?.addEventListener('submit', async (e) => {
      e.preventDefault(); els.employeeFormMsg.hidden = true;
      const sites = getSelectedSites(els.empSite || document.getElementById('emp-site'));
      const role = document.getElementById('emp-role').value;
      let department = els.empDepartment.value;
      if (role === 'client' && !department) department = 'Client';
      if (role === 'client' && !sites.length) {
        els.employeeFormMsg.textContent = 'Please select at least one project for this client';
        els.employeeFormMsg.hidden = false;
        return;
      }
      const body = {
        full_name: document.getElementById('emp-fullname').value.trim(),
        department,
        designation: document.getElementById('emp-designation').value.trim(),
        role,
        is_head: role === 'head',
        reporting_head_id: els.empReportingHead.value || null,
        site_name: sites[0] || null,
        site_names: sites.length ? sites : null,
        whatsapp_number: (document.getElementById('emp-whatsapp')?.value || '').trim() || null
      };
      try {
        const created = await api('/employees', { method: 'POST', body });
        els.employeeModal.hidden = true;
        showCredsModal(created.username, created.generated_password, {
          title: 'Employee added ✅',
          note: 'Share these login details with the employee — they won’t be shown again.',
        });
        loadEmployees(); refreshEmployeeDropdowns();
      } catch (err) { els.employeeFormMsg.textContent = err.message; els.employeeFormMsg.hidden = false; }
    });
    els.closeCredsModal?.addEventListener('click', () => { els.credsModal.hidden = true; });
    els.closeCredsModalBtn?.addEventListener('click', () => { els.credsModal.hidden = true; });

    // ─── Edit employee (designation + role + department + optional new password) ─
    function openEditEmployeeModal(emp) {
      els.editEmployeeFormMsg.hidden = true;
      els.editEmpId.value = emp.id;
      els.editEmpFullname.value = emp.full_name || '';
      hideLookupAddRows(['edit-emp-add-dept-row', 'edit-emp-add-desig-row']);
      renderEmployeeLookups({ department: emp.department || '', designation: emp.designation || '' });
      loadEmployeeLookups()
        .catch((err) => showToast(`Could not load departments/designations: ${err.message}`, 'error'))
        .finally(() => renderEmployeeLookups({ department: emp.department || '', designation: emp.designation || '' }));
      els.editEmpRole.value = emp.role || 'employee';
      // Reporting Head — can't be your own reporting head, so exclude self from the list.
      const headOptions = (state.master.employees || []).filter((e) => e.id !== emp.id);
      fillSelect(els.editEmpReportingHead, headOptions, { placeholder: '— None (Top level) —', labelKey: 'full_name' });
      els.editEmpReportingHead.value = emp.reporting_head_id || '';
      fillSiteMultiSelect(
        els.editEmpSite || document.getElementById('edit-emp-site'),
        state.master.projects || [],
        parseEmployeeSites(emp)
      );
      const waEl = document.getElementById('edit-emp-whatsapp');
      if (waEl) waEl.value = emp.whatsapp_number || '';
      setEditStatusToggle(emp.is_active !== false);
      els.editEmpPassword.value = '';
      els.editEmployeeModal.hidden = false;
    }
    // Reflects the given active/inactive state onto the toggle button's look + dataset.
    function setEditStatusToggle(isActive) {
      els.editEmpStatusToggle.dataset.active = isActive ? 'true' : 'false';
      els.editEmpStatusToggle.className = `status-toggle ${isActive ? 'active' : 'inactive'}`;
      els.editEmpStatusToggle.textContent = isActive ? 'Active' : 'Inactive';
    }
    els.editEmpStatusToggle?.addEventListener('click', () => {
      setEditStatusToggle(els.editEmpStatusToggle.dataset.active !== 'true');
    });
    els.closeEditEmployeeModal?.addEventListener('click', () => { closeSiteMultiSelects(); els.editEmployeeModal.hidden = true; });
    els.cancelEditEmployeeModal?.addEventListener('click', () => { closeSiteMultiSelects(); els.editEmployeeModal.hidden = true; });
    els.toggleEditPassword?.addEventListener('click', () => {
      const isPw = els.editEmpPassword.type === 'password';
      els.editEmpPassword.type = isPw ? 'text' : 'password';
      els.toggleEditPassword.textContent = isPw ? '🙈' : '👁';
    });
    els.editEmployeeForm?.addEventListener('submit', async (e) => {
      e.preventDefault(); els.editEmployeeFormMsg.hidden = true;
      const newPassword = els.editEmpPassword.value;
      if (newPassword && newPassword.length < 6) {
        els.editEmployeeFormMsg.textContent = 'Password must be at least 6 characters';
        els.editEmployeeFormMsg.hidden = false;
        return;
      }
      const role = els.editEmpRole.value;
      let department = els.editEmpDepartment.value.trim();
      if (role === 'client' && !department) department = 'Client';
      const body = {
        full_name: els.editEmpFullname.value.trim(),
        department,
        designation: els.editEmpDesignation.value.trim(),
        role,
        is_head: role === 'head',
        reporting_head_id: els.editEmpReportingHead.value || null, // optional — blank clears it
        is_active: els.editEmpStatusToggle.dataset.active === 'true'
      };
      const sites = getSelectedSites(els.editEmpSite || document.getElementById('edit-emp-site'));
      if (role === 'client' && !sites.length) {
        els.editEmployeeFormMsg.textContent = 'Please select at least one project for this client';
        els.editEmployeeFormMsg.hidden = false;
        return;
      }
      body.site_name = sites[0] || null;
      body.site_names = sites.length ? sites : null;
      body.whatsapp_number = (document.getElementById('edit-emp-whatsapp')?.value || '').trim() || null;
      if (newPassword) body.new_password = newPassword;
      try {
        await api(`/employees/${els.editEmpId.value}`, { method: 'PATCH', body });
        showToast('Employee updated ✅', 'success');
        els.editEmployeeModal.hidden = true;
        loadEmployees(); refreshEmployeeDropdowns();
      } catch (err) { els.editEmployeeFormMsg.textContent = err.message; els.editEmployeeFormMsg.hidden = false; }
    });

    // ─── Org Hierarchy (admin only) ────────────────────────────────────────────────
    // Root = whoever has no reporting_head_id (normally just Chirag Sir). Everyone
    // else nests under their reporting_head_id, however many levels deep. Inactive
    // employees are filtered out entirely before the tree is built, so deactivating
    // someone removes them (and, naturally, their own sub-tree moves up as orphans
    // — see buildOrgTree below) from the view immediately.
    // Enhanced: site-supervisor nesting, peer-row under Chirag, fit-to-view, PDF print.
    async function loadHierarchy() {
      els.hierarchyTreeContainer.innerHTML = `<div class="empty-state">Loading hierarchy…</div>`;
      ensureHierarchyDownloadButton();
      try {
        const [employees, sites] = await Promise.all([
          api('/employees'),
          api('/sites').catch(() => []),
        ]);
        const active = uniqueHierarchyEmployees(
          employees.filter((e) => e.is_active !== false && !isClientUserRow(e)),
        );
        const siteData = buildSiteHierarchyData(active, sites);
        renderOrgTree(active, siteData);
      } catch (err) { showToast(err.message, 'error'); }
    }

    function ensureHierarchyDownloadButton() {
      const view = document.getElementById('view-hierarchy');
      if (!view || !els.hierarchyTreeContainer) return;

      let btn = document.getElementById('orgDownloadPdfBtn');
      if (!btn) {
        const bar = document.createElement('div');
        bar.id = 'orgDownloadPdfBar';
        bar.style.cssText = 'display:flex;justify-content:flex-end;margin-bottom:12px;';
        bar.innerHTML = '<button type="button" id="orgDownloadPdfBtn" class="primary-btn primary-btn-inline">Download as PDF</button>';
        els.hierarchyTreeContainer.parentElement?.insertBefore(bar, els.hierarchyTreeContainer);
        btn = document.getElementById('orgDownloadPdfBtn');
      }
      if (!btn) return;

      // Always re-bind so HMR / remount does not leave a dead click handler.
      btn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        downloadOrgChartPdf();
      };
    }

    /**
     * Pack the org chart into a layout slot, then scale so:
     * - screen: full chart visible (no clipped leftmost Head)
     * - print: as large as possible on a single A3 landscape page
     */
    function fitOrgChartToView(mode = 'screen') {
      const wrap = els.hierarchyTreeContainer;
      if (!wrap) return;
      let slot = wrap.querySelector('.org-tree-slot');
      const fit = wrap.querySelector('.org-tree-fit');
      const treeEl = wrap.querySelector('.org-tree');
      if (!fit || !treeEl) return;

      if (!slot) {
        slot = document.createElement('div');
        slot.className = 'org-tree-slot';
        fit.parentNode.insertBefore(slot, fit);
        slot.appendChild(fit);
      }

      // A3 landscape printable area (420 × 297mm with 5mm margins) at 96dpi.
      const pageW = 1549;
      const pageH = 1085;
      const containerW = Math.max(wrap.clientWidth - 16, 280);

      fit.style.transform = 'none';
      fit.style.transformOrigin = 'top left';
      fit.style.zoom = '';
      fit.style.marginRight = '0';
      fit.style.marginBottom = '0';
      fit.style.width = 'max-content';
      fit.style.maxWidth = 'none';
      slot.style.width = 'max-content';
      slot.style.height = 'auto';
      slot.style.overflow = 'visible';
      slot.style.margin = '0 auto';
      slot.style.maxWidth = 'none';

      void fit.offsetWidth;

      if (typeof window.__drawOrgTreeLines === 'function') {
        window.__drawOrgTreeLines(treeEl, fit);
      }

      const natW = Math.max(fit.scrollWidth, fit.offsetWidth, 1);
      const natH = Math.max(fit.scrollHeight, fit.offsetHeight, 1);

      const availW = mode === 'print' ? pageW : containerW;
      const availH = mode === 'print'
        ? pageH
        : Math.max(window.innerHeight - wrap.getBoundingClientRect().top - 28, 360);

      // Screen: fit width. Print: largest scale that still fits one page (fill the sheet).
      let scale = Math.min(1, availW / natW);
      if (mode === 'print') {
        scale = Math.min(availW / natW, availH / natH);
      }

      const outW = Math.ceil(natW * scale);
      const outH = Math.ceil(natH * scale);

      fit.style.transformOrigin = 'top left';
      if (mode === 'print') {
        // `zoom` shrinks/grows layout size so print stays on one page.
        fit.style.transform = 'none';
        fit.style.zoom = String(Number(scale.toFixed(4)));
        fit.style.marginRight = '0';
        fit.style.marginBottom = '0';
      } else if (scale < 0.999) {
        fit.style.zoom = '';
        fit.style.transform = `scale(${scale.toFixed(4)})`;
        fit.style.marginRight = `${Math.ceil(-natW * (1 - scale))}px`;
        fit.style.marginBottom = `${Math.ceil(-natH * (1 - scale))}px`;
      } else {
        fit.style.zoom = '';
        fit.style.transform = 'none';
      }

      slot.style.width = `${outW}px`;
      slot.style.height = `${outH}px`;
      slot.style.overflow = 'hidden';
      slot.style.maxWidth = '100%';
      slot.style.margin = '0 auto';
      wrap.scrollLeft = 0;
      wrap.style.minHeight = `${outH + 8}px`;
      wrap.style.overflowX = 'hidden';

      if (mode === 'print') {
        wrap.style.overflow = 'hidden';
        wrap.style.maxHeight = `${outH + 8}px`;
        wrap.style.height = `${outH + 8}px`;
      } else {
        wrap.style.height = '';
        wrap.style.maxHeight = '';
      }
    }

    function restoreOrgChartAfterPrint() {
      const wrap = els.hierarchyTreeContainer;
      const marker = window.__orgPrintMarker;
      if (wrap && marker && marker.parentNode) {
        marker.parentNode.insertBefore(wrap, marker);
        marker.remove();
      }
      window.__orgPrintMarker = null;
      document.body.classList.remove('org-print-mode');
      if (wrap) {
        wrap.style.overflow = '';
        wrap.style.overflowX = 'hidden';
        wrap.style.maxHeight = '';
        wrap.style.height = '';
        const fit = wrap.querySelector('.org-tree-fit');
        if (fit) fit.style.zoom = '';
      }
      const view = document.getElementById('view-hierarchy');
      if (view) view.style.display = '';
      fitOrgChartToView('screen');
    }

    function downloadOrgChartPdf() {
      try {
        const wrap = els.hierarchyTreeContainer;
        if (!wrap || !wrap.querySelector('.org-tree-fit')) {
          showToast('Open Org Hierarchy first, then download.', 'error');
          return;
        }
        // Isolate chart as body child so other UI cannot create phantom print pages.
        if (!window.__orgPrintMarker) {
          const marker = document.createComment('org-print-placeholder');
          wrap.parentNode.insertBefore(marker, wrap);
          window.__orgPrintMarker = marker;
          document.body.appendChild(wrap);
        }
        document.body.classList.add('org-print-mode');
        const view = document.getElementById('view-hierarchy');
        if (view) {
          view.hidden = false;
          view.style.display = 'block';
        }
        fitOrgChartToView('print');
        setTimeout(() => {
          try {
            fitOrgChartToView('print');
            window.print();
          } catch (err) {
            console.error('[org-chart] print failed', err);
            restoreOrgChartAfterPrint();
            showToast(err.message || 'PDF download failed', 'error');
          }
        }, 150);
      } catch (err) {
        console.error('[org-chart] download failed', err);
        restoreOrgChartAfterPrint();
        showToast(err.message || 'PDF download failed', 'error');
      }
    }

    function uniqueHierarchyEmployees(employees) {
      const seenIds = new Set();
      const seenNames = new Set();
      const duplicates = [];
      const unique = employees.filter((employee) => {
        const nameKey = String(employee.full_name || '').trim().toLowerCase().replace(/\s+/g, ' ');
        const isDuplicate = (employee.id && seenIds.has(employee.id)) || (nameKey && seenNames.has(nameKey));
        if (isDuplicate) {
          duplicates.push(employee.full_name || employee.id);
          return false;
        }
        if (employee.id) seenIds.add(employee.id);
        if (nameKey) seenNames.add(nameKey);
        return true;
      });
      if (duplicates.length) console.warn('[org-chart] duplicate employee rows ignored:', duplicates);
      return unique;
    }

    function orgRoleRank(employee) {
      const blob = [employee?.role, employee?.designation, employee?.department]
        .map((value) => String(value || '').toLowerCase())
        .join(' ')
        .replace(/[.-]/g, ' ');
      if (/\badmin\b/.test(String(employee?.role || '').toLowerCase())) return 0;
      if (employee?.is_head || /\bhead\b|project head|site head/.test(blob)) return 1;
      if (/co[-\s]*ordinator/.test(blob)) return 2;
      if (/incharge/.test(blob)) return 3;
      if (/(?:jr|junior)\s+(?:site\s+)?engineer/.test(blob)) return 6;
      if (/(?:sr|senior)\s+(?:site\s+)?engineer/.test(blob)) return 4;
      if (/engineer/.test(blob)) return 5;
      return 7;
    }

    function orgRoleLabel(rank) {
      return [
        'Admin',
        'Head',
        'Co-ordinator',
        'Site Incharge',
        'Sr. Site Engineer',
        'Site Engineer',
        'Jr. Site Engineer',
        'Other',
      ][rank] || 'Other';
    }

    function orgNodeMeta(node) {
      if (node.isOrgDept) return 'Department';
      if (node.orgRoleRank >= 0 && node.orgRoleRank < 7) return orgRoleLabel(node.orgRoleRank);
      return String(node.designation || '').trim() || 'Office';
    }

    function orgNodeSitesLabel(node) {
      if (!node || node.isOrgDept || node.isOrgGroup) return '';
      return parseEmployeeSites(node).join(', ');
    }

    function sortOrgNodes(a, b) {
      return (a.orgRoleRank - b.orgRoleRank)
        || String(a.full_name || '').localeCompare(String(b.full_name || ''));
    }

    function normalizeSiteKey(s) {
      return String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
    }

    function buildSiteHierarchyData(employees, sites) {
      const byId = new Map((employees || []).map((e) => [e.id, e]));
      const empSitesMap = new Map();
      const siteHeadMap = new Map();
      const siteCoordMap = new Map();

      const addEmpSite = (empId, siteKey) => {
        if (!empId || !siteKey || !byId.has(empId)) return;
        if (!empSitesMap.has(empId)) empSitesMap.set(empId, new Set());
        empSitesMap.get(empId).add(siteKey);
      };

      (employees || []).forEach((emp) => {
        parseEmployeeSites(emp).forEach((name) => addEmpSite(emp.id, normalizeSiteKey(name)));
      });

      (sites || []).forEach((site) => {
        const key = normalizeSiteKey(site?.name);
        if (!key) return;
        const headId = site.site_incharge_id && byId.has(site.site_incharge_id) ? site.site_incharge_id : null;
        const coordId = site.coordinator_id && byId.has(site.coordinator_id) ? site.coordinator_id : null;
        if (headId) {
          siteHeadMap.set(key, headId);
          addEmpSite(headId, key);
        }
        if (coordId) {
          siteCoordMap.set(key, coordId);
          addEmpSite(coordId, key);
        }
        const memberIds = [
          ...(Array.isArray(site.team_leader_ids) ? site.team_leader_ids : []),
          site.team_leader_id,
          site.site_engineer_id,
        ];
        memberIds.forEach((id) => addEmpSite(id, key));
      });

      return { empSitesMap, siteHeadMap, siteCoordMap };
    }

    function isCarDriverOrOfficeBoy(node) {
      const blob = [node?.role, node?.designation, node?.department, node?.full_name]
        .map((value) => String(value || '').toLowerCase())
        .join(' ');
      return /car\s*drivers?|office\s*boys?|officeboy/.test(blob);
    }

    function isHrPerson(node) {
      const blob = [node?.role, node?.designation, node?.department, node?.full_name]
        .map((value) => String(value || '').toLowerCase())
        .join(' ');
      if (node?.isOrgDept) return false;
      return /\bhr\b|human\s*resources?/.test(blob);
    }

    function isChiragShah(node) {
      return String(node?.full_name || '').trim().toLowerCase().replace(/\s+/g, ' ') === 'chirag shah';
    }

    /** Remove matching nodes from a subtree; collect them into `out`. */
    function detachMatching(node, predicate, out) {
      if (!node?.children?.length) return;
      const keep = [];
      node.children.forEach((child) => {
        detachMatching(child, predicate, out);
        if (predicate(child)) out.push(child);
        else keep.push(child);
      });
      node.children = keep;
    }

    function normalizeHeadBranch(head, byId, siteData) {
      const empSitesMap = siteData?.empSitesMap || new Map();
      const siteCoordMap = siteData?.siteCoordMap || new Map();
      const branch = [];
      const visit = (node) => {
        (node.children || []).forEach((child) => {
          branch.push(child);
          visit(child);
        });
      };
      visit(head);
      branch.forEach((node) => { node.children = []; });
      head.children = [];

      const byRank = new Map();
      branch.forEach((node) => {
        if (!byRank.has(node.orgRoleRank)) byRank.set(node.orgRoleRank, []);
        byRank.get(node.orgRoleRank).push(node);
      });
      byRank.forEach((list) => list.sort(sortOrgNodes));

      const placed = new Set();
      const lifted = [];
      const branchIds = new Set(branch.map((n) => n.id));

      const takeLifted = (node) => {
        if (isCarDriverOrOfficeBoy(node) || isHrPerson(node)) {
          lifted.push(node);
          placed.add(node.id);
          return true;
        }
        return false;
      };

      const sharedSiteCount = (aId, bId) => {
        const aSites = empSitesMap.get(aId);
        const bSites = empSitesMap.get(bId);
        if (!aSites?.size || !bSites?.size) return 0;
        let count = 0;
        aSites.forEach((s) => { if (bSites.has(s)) count += 1; });
        return count;
      };

      const findSiteParent = (node, candidateRanks) => {
        const nodeSites = empSitesMap.get(node.id);
        for (const r of candidateRanks) {
          const candidates = (byRank.get(r) || []).filter((c) => placed.has(c.id));
          if (!candidates.length) continue;

          // 1. Prefer explicit reporting_head_id if it sits in this tier
          if (node.reporting_head_id) {
            const direct = candidates.find((c) => c.id === node.reporting_head_id);
            if (direct) return direct;
          }

          // 2. For Site Incharge / lower tiers looking at Co-ordinator (rank 2), check siteCoordMap
          if (r === 2 && nodeSites?.size) {
            for (const sKey of nodeSites) {
              const coordId = siteCoordMap.get(sKey);
              const coordMatch = coordId && candidates.find((c) => c.id === coordId);
              if (coordMatch) return coordMatch;
            }
          }

          // 3. Pick candidate in this tier sharing the most sites with node
          let best = null;
          let bestScore = 0;
          for (const c of candidates) {
            const score = sharedSiteCount(node.id, c.id);
            if (score > bestScore) {
              bestScore = score;
              best = c;
            }
          }
          if (best) return best;
        }
        return null;
      };

      // Rank 2: Co-ordinator -> directly under Head
      (byRank.get(2) || []).forEach((node) => {
        if (placed.has(node.id) || takeLifted(node)) return;
        head.children.push(node);
        placed.add(node.id);
      });

      // Rank 3: Site Incharge -> under Co-ordinator (2) of shared site, else Head
      // Rank 4: Sr. Site Engineer -> under Site Incharge (3) -> Co-ordinator (2), else Head
      // Rank 5: Site Engineer -> under Sr. Site Engineer (4) -> Site Incharge (3) -> Co-ordinator (2), else Head
      // Rank 6: Jr. Site Engineer -> under Site Engineer (5) -> Sr. Site Engineer (4) -> Site Incharge (3) -> Co-ordinator (2), else Head
      const parentChainByRank = {
        3: [2],
        4: [3, 2],
        5: [4, 3, 2],
        6: [5, 4, 3, 2],
      };

      [3, 4, 5, 6].forEach((r) => {
        (byRank.get(r) || []).forEach((node) => {
          if (placed.has(node.id) || takeLifted(node)) return;
          const parent = findSiteParent(node, parentChainByRank[r]) || head;
          parent.children.push(node);
          placed.add(node.id);
        });
      });

      (byRank.get(7) || []).forEach((node) => {
        if (placed.has(node.id) || takeLifted(node)) return;
        const directParent = node.reporting_head_id && branchIds.has(node.reporting_head_id)
          ? byId.get(node.reporting_head_id)
          : null;
        (directParent && placed.has(directParent.id) ? directParent : head).children.push(node);
        placed.add(node.id);
      });

      branch.forEach((node) => {
        if (placed.has(node.id)) return;
        takeLifted(node);
      });

      return lifted;
    }

    function buildOrgTree(employees, siteData = {}) {
      const empSitesMap = siteData?.empSitesMap || new Map();
      const siteHeadMap = siteData?.siteHeadMap || new Map();
      const nodes = employees.map((employee) => ({
        ...employee,
        orgRoleRank: orgRoleRank(employee),
        children: [],
      }));
      const byId = new Map(nodes.map((node) => [node.id, node]));
      const roots = [];
      nodes.forEach((node) => {
        const parent = node.reporting_head_id ? byId.get(node.reporting_head_id) : null;
        if (parent && parent.id !== node.id) parent.children.push(node);
        else roots.push(node);
      });
      const chirag = nodes.find((node) => isChiragShah(node));
      const mainHeads = chirag
        ? chirag.children.filter((node) => node.orgRoleRank === 0 || node.orgRoleRank === 1)
        : nodes.filter((node) => {
          if (node.orgRoleRank !== 1) return false;
          const parent = node.reporting_head_id ? byId.get(node.reporting_head_id) : null;
          return parent?.orgRoleRank === 1;
        });
      const mainHeadIds = new Set(mainHeads.map((h) => h.id));

      // Ensure site co-ordinators & site staff whose site belongs to a Head are grouped under that Head
      // when they are not already nested inside another Head's branch.
      const isUnderAnyMainHead = (node) => {
        let cur = node;
        const seen = new Set();
        while (cur && cur.reporting_head_id && !seen.has(cur.id)) {
          seen.add(cur.id);
          if (mainHeadIds.has(cur.reporting_head_id)) return true;
          cur = byId.get(cur.reporting_head_id);
        }
        return false;
      };

      nodes.forEach((node) => {
        if (node.orgRoleRank < 2 || node.orgRoleRank > 6) return;
        if (isCarDriverOrOfficeBoy(node) || isHrPerson(node)) return;
        if (isUnderAnyMainHead(node)) return;
        const nodeSites = empSitesMap.get(node.id);
        if (!nodeSites?.size) return;
        for (const sKey of nodeSites) {
          const headId = siteHeadMap.get(sKey);
          if (headId && mainHeadIds.has(headId)) {
            const headNode = byId.get(headId);
            if (headNode && headNode.id !== node.id) {
              // Detach from Chirag or roots if present there
              if (chirag) {
                chirag.children = chirag.children.filter((c) => c.id !== node.id);
              }
              const rootIdx = roots.findIndex((r) => r.id === node.id);
              if (rootIdx !== -1) roots.splice(rootIdx, 1);
              headNode.children.push(node);
            }
            break;
          }
        }
      });

      const lifted = [];
      mainHeads.forEach((head) => {
        head.orgRoleRank = 1;
        lifted.push(...normalizeHeadBranch(head, byId, siteData));
      });

      // Under Chirag Shah — ONE level: Heads + HR + Car Driver + Office Boy (same row).
      if (chirag) {
        mainHeads.forEach((head) => {
          detachMatching(head, (n) => isCarDriverOrOfficeBoy(n) || isHrPerson(n), lifted);
        });
        detachMatching(chirag, (n) => isCarDriverOrOfficeBoy(n) || isHrPerson(n), lifted);

        for (let i = roots.length - 1; i >= 0; i -= 1) {
          const node = roots[i];
          if (node === chirag || node.orgRoleRank <= 1) continue;
          if (!isHrPerson(node) && !isCarDriverOrOfficeBoy(node)) continue;
          lifted.push(node);
          roots.splice(i, 1);
        }

        const heads = [];
        chirag.children.forEach((child) => {
          if (child.isOrgDept) return;
          if (child.orgRoleRank === 0 || child.orgRoleRank === 1) heads.push(child);
          else lifted.push(child);
        });

        const seen = new Set();
        const uniq = (list) => {
          const out = [];
          list.forEach((node) => {
            const key = node.id || String(node.full_name || '').trim().toLowerCase();
            if (!key || seen.has(key)) return;
            seen.add(key);
            out.push(node);
          });
          return out;
        };

        const hrPeople = uniq(lifted.filter((n) => isHrPerson(n)));
        const drivers = uniq(lifted.filter((n) => {
          const blob = [n.role, n.designation, n.department].map((v) => String(v || '').toLowerCase()).join(' ');
          return /car\s*drivers?/.test(blob);
        }));
        const officeBoys = uniq(lifted.filter((n) => {
          const blob = [n.role, n.designation, n.department].map((v) => String(v || '').toLowerCase()).join(' ');
          return /office\s*boys?|officeboy/.test(blob);
        }));
        const otherPeers = uniq(lifted.filter((n) =>
          !isHrPerson(n) && !isCarDriverOrOfficeBoy(n) && n.orgRoleRank > 1));

        // HR person(s) on the same peer row — not a department with someone hanging below.
        const hrPeers = hrPeople.length
          ? hrPeople
          : [{
            id: `org-dept-hr-${chirag.id}`,
            full_name: 'HR',
            designation: 'Department',
            department: 'HR',
            orgRoleRank: 1,
            isOrgDept: true,
            children: [],
          }];

        chirag.children = [
          ...uniq(heads).sort(sortOrgNodes),
          ...hrPeers,
          ...drivers,
          ...officeBoys,
          ...otherPeers,
        ];
        chirag._orgPeerRow = true;
      }

      const sortTree = (node) => {
        if (!node._orgPeerRow) node.children.sort(sortOrgNodes);
        node.children.forEach(sortTree);
      };
      roots.sort(sortOrgNodes).forEach(sortTree);
      return roots;
    }

    function orgInitials(name) {
      return (name || '?').trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('');
    }

    function shouldStackChildren(children, parentNode = null) {
      if (!children?.length) return false;
      const allLeaves = children.every((child) => !child.children?.length);
      // Heads: left spine even when some children have their own nested teams.
      if (parentNode?.orgRoleRank === 1 && !parentNode?.isOrgDept && children.length >= 1) {
        return true;
      }
      if (allLeaves && children.length >= 2) return true;
      const leafHeavy = children.filter((child) => !child.children?.length || child.children.length <= 1).length;
      return children.length >= 4 && leafHeavy >= Math.ceil(children.length * 0.75);
    }

    function renderOrgNode(node, depth = 0, renderedIds = new Set()) {
      const nodeKey = node.id || String(node.full_name || '').trim().toLowerCase().replace(/\s+/g, ' ');
      if (renderedIds.has(nodeKey)) return null;
      renderedIds.add(nodeKey);
      const branch = document.createElement('div');
      branch.className = 'org-branch';

      const nodeEl = document.createElement('div');
      const level = Math.min(depth, 3);
      if (node.isOrgGroup) {
        nodeEl.className = 'org-node-group-anchor';
      } else {
        const deptClass = node.isOrgDept ? ' org-node-dept' : '';
        nodeEl.className = `org-node org-node-d${level}${depth === 0 ? ' org-node-root' : ''}${deptClass}`;
        const meta = orgNodeMeta(node);
        const sitesLabel = orgNodeSitesLabel(node);
        const titleParts = [node.full_name, meta, sitesLabel].filter(Boolean);
        nodeEl.title = titleParts.join(' — ');
        const avatar = node.isOrgDept ? 'HR' : orgInitials(node.full_name);
        nodeEl.innerHTML = `
          <div class="org-node-avatar">${escapeHtml(avatar)}</div>
          <div class="org-node-info">
            <span class="org-node-name">${escapeHtml(node.full_name)}</span>
            <span class="org-node-meta">${escapeHtml(meta)}</span>
            ${sitesLabel ? `<span class="org-node-sites">${escapeHtml(sitesLabel)}</span>` : ''}
          </div>
        `;
      }
      branch.appendChild(nodeEl);

      if (node.children && node.children.length) {
        const childrenWrap = document.createElement('div');
        const peerRow = !!node._orgPeerRow || isChiragShah(node);
        if (peerRow) {
          childrenWrap.className = 'org-branch-children org-branch-children-peers';
        } else {
          childrenWrap.className = shouldStackChildren(node.children, node)
            ? 'org-branch-children org-branch-children-stack'
            : 'org-branch-children';
        }
        const kids = peerRow ? node.children : [...node.children].sort(sortOrgNodes);
        kids.forEach((child) => {
          const childBranch = renderOrgNode(child, depth + 1, renderedIds);
          if (childBranch) childrenWrap.appendChild(childBranch);
        });
        if (!childrenWrap.children.length) return branch;
        branch.appendChild(childrenWrap);
      }
      return branch;
    }

    /** Scale chart to container width so the user never needs horizontal scroll. */
    function renderOrgTree(employees, siteData = {}) {
      const roots = buildOrgTree(employees, siteData);

      els.hierarchyTreeContainer.innerHTML = '';
      if (!roots.length) {
        els.hierarchyTreeContainer.innerHTML = `<div class="org-tree-empty">No active employees to show yet.</div>`;
        return;
      }
      const fitEl = document.createElement('div');
      fitEl.className = 'org-tree-fit';
      const treeEl = document.createElement('div');
      treeEl.className = 'org-tree';
      const renderedIds = new Set();
      roots.forEach((root) => {
        const rootBranch = renderOrgNode(root, 0, renderedIds);
        if (rootBranch) treeEl.appendChild(rootBranch);
      });
      fitEl.appendChild(treeEl);
      els.hierarchyTreeContainer.appendChild(fitEl);

      requestAnimationFrame(() => {
        requestAnimationFrame(() => fitOrgChartToView('screen'));
      });
    }

    function drawOrgTreeLines(treeEl, fitEl = null) {
      const host = fitEl || treeEl.parentElement || els.hierarchyTreeContainer;
      const existing = host.querySelector('.org-tree-svg');
      if (existing) existing.remove();

      const hostRect = host.getBoundingClientRect();
      const svgNS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('class', 'org-tree-svg');
      const width = Math.max(host.scrollWidth, treeEl.scrollWidth, 1);
      const height = Math.max(host.scrollHeight, treeEl.scrollHeight, 1);
      svg.setAttribute('width', width);
      svg.setAttribute('height', height);

      const addLine = (d) => {
        const path = document.createElementNS(svgNS, 'path');
        path.setAttribute('class', 'org-line');
        path.setAttribute('fill', 'none');
        path.setAttribute('d', d);
        svg.appendChild(path);
      };

      const curveToChild = (px, py, cx, cy) => {
        const midY = py + Math.max(8, (cy - py) * 0.42);
        const bend = Math.min(14, Math.abs(cx - px) * 0.3);
        if (Math.abs(cx - px) < 2) return `M ${px} ${py} V ${cy}`;
        return `M ${px} ${py} V ${midY - bend} C ${px} ${midY}, ${cx} ${midY}, ${cx} ${midY + bend} V ${cy}`;
      };

      treeEl.querySelectorAll('.org-branch').forEach((branch) => {
        const parentNode = branch.querySelector(':scope > .org-node, :scope > .org-node-group-anchor');
        const childrenWrap = branch.querySelector(':scope > .org-branch-children');
        if (!parentNode || !childrenWrap) return;

        const pRect = parentNode.getBoundingClientRect();
        const px = pRect.left + pRect.width / 2 - hostRect.left;
        const py = pRect.bottom - hostRect.top;
        const kids = Array.from(childrenWrap.children)
          .map((childBranch) => childBranch.querySelector(':scope > .org-node, :scope > .org-node-group-anchor'))
          .filter(Boolean);

        if (childrenWrap.classList.contains('org-branch-children-stack') && kids.length) {
          const first = kids[0].getBoundingClientRect();
          const last = kids[kids.length - 1].getBoundingClientRect();
          const wrapRect = childrenWrap.getBoundingClientRect();
          // Spine lives inside the stack’s padding gutter — never outside the chart (no clip).
          const spineX = wrapRect.left - hostRect.left + 8;
          const elbowY = py + 12;
          const firstCy = first.top + first.height / 2 - hostRect.top;
          const lastCy = last.top + last.height / 2 - hostRect.top;
          const spineBot = Math.max(firstCy, lastCy);
          addLine(`M ${px} ${py} V ${elbowY} H ${spineX} V ${spineBot}`);
          kids.forEach((childNode) => {
            const cRect = childNode.getBoundingClientRect();
            const cy = cRect.top + cRect.height / 2 - hostRect.top;
            const cleft = cRect.left - hostRect.left;
            addLine(`M ${spineX} ${cy} H ${Math.max(cleft, spineX)}`);
          });
          return;
        }

        kids.forEach((childNode) => {
          const cRect = childNode.getBoundingClientRect();
          const cx = cRect.left + cRect.width / 2 - hostRect.left;
          const cy = cRect.top - hostRect.top;
          addLine(curveToChild(px, py, cx, cy));
        });
      });

      host.insertBefore(svg, treeEl);
    }

    // Re-bind after drawOrgTreeLines is defined
    window.__drawOrgTreeLines = drawOrgTreeLines;

    let orgTreeResizeTimer = null;
    window.addEventListener('resize', () => {
      if (state.activeView !== 'hierarchy') return;
      clearTimeout(orgTreeResizeTimer);
      orgTreeResizeTimer = setTimeout(() => fitOrgChartToView('screen'), 120);
    });
    window.addEventListener('afterprint', () => {
      restoreOrgChartAfterPrint();
    });

    // ─── Permissions (admin only) ──────────────────────────────────────────────────
    let permissionsEmployees = [];
    async function loadPermissions() {
      els.permissionsTableBody.innerHTML = `<tr><td colspan="13" class="empty-state">Loading employees…</td></tr>`;
      const filterInput = document.getElementById('permissionsEmployeeFilter');
      if (filterInput && filterInput.dataset.tfBound !== '1') {
        filterInput.dataset.tfBound = '1';
        filterInput.addEventListener('input', () => renderPermissionsTable(permissionsEmployees));
      }
      try {
        permissionsEmployees = (await api('/employees'))
          .filter((e) => !isClientUserRow(e) && e.is_active !== false)
          .sort((a, b) =>
            String(a.full_name || '').localeCompare(String(b.full_name || ''), undefined, { sensitivity: 'base' })
          );
        renderPermissionsTable(permissionsEmployees);
      } catch (err) { showToast(err.message, 'error'); }
    }
    function renderPermissionsTable(employees) {
      if (!employees.length) {
        els.permissionsTableBody.innerHTML = `<tr><td colspan="13" class="empty-state">No employees yet</td></tr>`;
        return;
      }
      const query = String(document.getElementById('permissionsEmployeeFilter')?.value || '')
        .trim()
        .toLocaleLowerCase();
      const filtered = query
        ? employees.filter((emp) => String(emp.full_name || '').toLocaleLowerCase().includes(query))
        : employees;
      if (!filtered.length) {
        els.permissionsTableBody.innerHTML = `<tr><td colspan="13" class="empty-state">No employees match that name</td></tr>`;
        return;
      }
      els.permissionsTableBody.innerHTML = '';
      const sorted = [...filtered].sort((a, b) =>
        String(a.full_name || '').localeCompare(String(b.full_name || ''), undefined, { sensitivity: 'base' })
      );
      sorted.forEach((emp) => {
        const tr = document.createElement('tr');
        const isAdminRow = emp.role === 'admin';
        tr.innerHTML = `
          <td><strong style="font-weight:600">${escapeHtml(emp.full_name)}</strong></td>
          <td><span class="role-pill ${emp.role}">${emp.role}</span></td>
        `;
        const flags = [
          ['can_add_task', 'Add task'],
          ['can_add_site', 'Add site'],
          ['can_add_employee', 'Add employee'],
          ['can_resolve_tickets', 'Resolve tickets'],
          ['can_verify', 'Verify tasks'],
          ['is_mis_executive', 'MIS Executive'],
          ['can_switch_office_site', 'Office ↔ Site'],
          ['can_switch_office_mdo', 'Office ↔ MDO'],
          ['can_upload_files', 'Upload Files'],
          ['can_view_all_files', 'All Files'],
          ['can_access_monthly_report', 'Monthly Report'],
        ];
        flags.forEach(([flag, label]) => {
          const td = document.createElement('td');
          td.className = 'perm-col';
          const btn = document.createElement('button');
          // Office↔Site also shows Yes when Head role / is_head already grants it
          const autoSite =
            flag === 'can_switch_office_site' &&
            (emp.role === 'head' || !!emp.is_head);
          const autoMdo =
            flag === 'can_switch_office_mdo' &&
            /process controller/i.test(`${emp.designation || ''} ${emp.role || ''} ${emp.department || ''}`);
          const checked = isAdminRow || autoSite || autoMdo || !!emp[flag];
          btn.className = `status-toggle ${checked ? 'active' : 'inactive'}`;
          btn.textContent = checked ? 'Yes' : 'No';
          btn.title = isAdminRow
            ? 'Admins already have full access'
            : autoSite
              ? 'Head role already has Office ↔ Site'
              : autoMdo
                ? 'Process Controller already has Office ↔ MDO'
                : `Toggle "${label}" for ${emp.full_name}`;
          if (isAdminRow || autoSite || autoMdo) {
            btn.disabled = true;
          } else {
            btn.addEventListener('click', () => togglePermission(emp, flag));
          }
          td.appendChild(btn);
          tr.appendChild(td);
        });
        els.permissionsTableBody.appendChild(tr);
      });
    }
    async function togglePermission(emp, flag) {
      try {
        const next = !emp[flag];
        const body = { [flag]: next };
        await api(`/employees/${emp.id}`, { method: 'PATCH', body });
        emp[flag] = next;
        showToast(`Permission updated for ${emp.full_name} ✅`, 'success');
        loadPermissions();
      } catch (err) { showToast(err.message, 'error'); }
    }

    function filterVisibilityRows() {
      const input = document.getElementById('visibilitySearchInput');
      const body = document.getElementById('visibilityTableBody');
      if (!body) return;
      const q = String(input?.value || '').trim().toLowerCase();
      body.querySelectorAll('tr[data-search]').forEach((tr) => {
        const hay = tr.getAttribute('data-search') || '';
        tr.hidden = Boolean(q) && !hay.includes(q);
      });
    }

    document.getElementById('visibilitySearchInput')?.addEventListener('input', filterVisibilityRows);

    async function loadVisibility() {
      const body = document.getElementById('visibilityTableBody');
      if (!body) return;
      body.innerHTML = `<tr><td colspan="6" class="empty-state">Loading…</td></tr>`;
      try {
        const data = await api('/master/nav-visibility');
        state.navVis = data.map || {};
        const roles = data.roles || ['admin', 'mis', 'employee', 'site', 'site_head'];
        const modules = [...(data.modules || [])].sort((a, b) =>
          String(a.label || a.key || '').localeCompare(String(b.label || b.key || ''), undefined, { sensitivity: 'base' })
        );
        body.innerHTML = '';
        modules.forEach((mod) => {
          const tr = document.createElement('tr');
          tr.setAttribute('data-search', `${mod.label || ''} ${mod.key || ''} ${mod.area || ''}`.toLowerCase());
          const name = document.createElement('td');
          const adminLocked = mod.key === 'add' || mod.key === 'all' || mod.key === 'overdue' || mod.key === 'rating-report';
          name.innerHTML = `<strong>${escapeHtml(mod.label)}</strong><div class="td-muted">${escapeHtml(mod.area)}${adminLocked ? ' · Admin always on; other roles editable' : ''
            }</div>`;
          tr.appendChild(name);
          const row = state.navVis[mod.key] || {};
          roles.forEach((r) => {
            const td = document.createElement('td');
            td.className = 'perm-col';
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            const adminAlways = adminLocked && r === 'admin';
            cb.checked = adminAlways ? true : row[r] !== false;
            cb.dataset.mod = mod.key;
            cb.dataset.role = r;
            if (adminAlways) {
              cb.disabled = true;
              cb.title = 'Admin always has this screen';
            }
            td.appendChild(cb);
            tr.appendChild(td);
          });
          body.appendChild(tr);
        });
        filterVisibilityRows();
      } catch (err) {
        body.innerHTML = `<tr><td colspan="6" class="empty-state">${escapeHtml(err.message)}</td></tr>`;
      }
    }

    document.getElementById('visibilitySaveBtn')?.addEventListener('click', async () => {
      const body = document.getElementById('visibilityTableBody');
      if (!body) return;
      const map = {};
      body.querySelectorAll('input[type="checkbox"][data-mod]').forEach((cb) => {
        const k = cb.dataset.mod;
        if (!map[k]) map[k] = {};
        if (cb.disabled && (k === 'add' || k === 'all' || k === 'overdue') && cb.dataset.role === 'admin') {
          map[k].admin = true;
          return;
        }
        map[k][cb.dataset.role] = cb.checked;
      });
      try {
        const saved = await api('/master/nav-visibility', { method: 'PUT', body: { map } });
        state.navVis = saved.map || map;
        showToast('Visibility saved. Reloading menus…', 'success');
        buildNav();
        setupTopbarQuick();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // ─── Automatic WhatsApp reminder switches (MIS) ───────────────────────────
    async function loadReminderSettings() {
      const wrap = document.getElementById('reminderSettings');
      if (!wrap) return;
      try {
        const data = await api('/master/reminder-settings');
        const s = data.settings || {};
        const set = (id, prop, value) => {
          const el = document.getElementById(id);
          if (el) el[prop] = value;
        };
        set('rsDailyOverdue', 'checked', s.daily_overdue_whatsapp !== false);
        set('rsAcceptNudge', 'checked', s.accept_nudge_whatsapp !== false);
        set('rsAcceptMinutes', 'value', s.accept_nudge_minutes ?? 20);
        set('rsAcceptMaxHours', 'value', s.accept_nudge_max_hours ?? 4);
        set('rsOverdueSince', 'value', String(s.overdue_since_date || '').slice(0, 10));
      } catch (_) { /* defaults already rendered */ }
    }

    document.getElementById('reminderSettingsSaveBtn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const settings = {
        daily_overdue_whatsapp: !!document.getElementById('rsDailyOverdue')?.checked,
        accept_nudge_whatsapp: !!document.getElementById('rsAcceptNudge')?.checked,
        accept_nudge_minutes: Number(document.getElementById('rsAcceptMinutes')?.value) || 20,
        accept_nudge_max_hours: Number(document.getElementById('rsAcceptMaxHours')?.value) || 4,
        overdue_since_date: document.getElementById('rsOverdueSince')?.value || undefined,
      };
      btn.disabled = true;
      try {
        await api('/master/reminder-settings', { method: 'PUT', body: { settings } });
        showToast('Reminder settings saved', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });

    // ─── Master data ──────────────────────────────────────────────────────────────
    async function loadMasterDataView() {
      try {
        const [departments, taskTypes] = await Promise.all([
          api('/master/departments'), api('/master/task-types')
        ]);
        renderSimpleNameTable(els.departmentsTableBody, departments);
        renderSimpleNameTable(els.taskTypesTableBody, taskTypes, { showTaskTypeOrigin: true });
      } catch (err) { showToast(err.message, 'error'); }
    }
    function renderSimpleNameTable(tbody, items, { showTaskTypeOrigin = false } = {}) {
      const sorted = sortByLabel(items);
      if (!sorted.length) {
        tbody.innerHTML = `<tr><td class="empty-state" colspan="${showTaskTypeOrigin ? 2 : 1}">None yet — add one above</td></tr>`;
        return;
      }
      tbody.innerHTML = '';
      sorted.forEach((item) => {
        const tr = document.createElement('tr');
        const origin = item.is_default === false
          ? '<span class="pill pill-Completed">New — checkpoints editable</span>'
          : '<span class="pill pill-Pending">Default — admin can add checkpoints if empty</span>';
        tr.innerHTML = `<td>${escapeHtml(item.name)}</td>${showTaskTypeOrigin ? `<td>${origin}</td>` : ''}`;
        tbody.appendChild(tr);
      });
    }
    els.addDepartmentForm?.addEventListener('submit', async (e) => {
      e.preventDefault(); els.addDepartmentMsg.hidden = true;
      const nameInput = document.getElementById('new-department-name');
      try {
        await api('/master/departments', { method: 'POST', body: { name: nameInput.value.trim() } });
        showToast('Department added ✅', 'success'); nameInput.value = '';
        loadMasterDataView(); loadMasterData();
      } catch (err) { els.addDepartmentMsg.textContent = err.message; els.addDepartmentMsg.hidden = false; }
    });
    els.addTaskTypeForm?.addEventListener('submit', async (e) => {
      e.preventDefault(); els.addTaskTypeMsg.hidden = true;
      const nameInput = document.getElementById('new-tasktype-name');
      try {
        await api('/master/task-types', { method: 'POST', body: { name: nameInput.value.trim() } });
        showToast('Task type added ✅', 'success'); nameInput.value = '';
        loadMasterDataView(); loadMasterData();
      } catch (err) { els.addTaskTypeMsg.textContent = err.message; els.addTaskTypeMsg.hidden = false; }
    });

    // ─── Manage Sites ─────────────────────────────────────────────────────────────
    const DEFAULT_SITE_PROJECT_TYPES = ['Commercial', 'Industrial', 'Institutional', 'Residential'];
    let siteProjectTypeOptions = [...DEFAULT_SITE_PROJECT_TYPES];

    function mergeSiteProjectTypesFromSites(sites) {
      const set = new Set(DEFAULT_SITE_PROJECT_TYPES);
      (sites || []).forEach((s) => {
        const t = String(s.project_type || '').trim();
        if (t) set.add(t);
      });
      siteProjectTypeOptions = [...set].sort((a, b) => a.localeCompare(b));
    }

    function fillSiteProjectTypeSelect(selected) {
      const sel = document.getElementById('site-type');
      if (!sel) return;
      sel.innerHTML = '<option value="">Select project type</option>';
      siteProjectTypeOptions.forEach((name) => {
        const opt = document.createElement('option');
        opt.value = name;
        opt.textContent = name;
        sel.appendChild(opt);
      });
      if (selected) sel.value = selected;
    }

    function dateInputValue(raw) {
      if (!raw) return '';
      return String(raw).slice(0, 10);
    }

    function empRoleBlob(emp) {
      return [emp?.department, emp?.designation, emp?.role]
        .map((s) => String(s || '').toLowerCase())
        .join(' ');
    }

    function isClientEmployee(emp) {
      const role = String(emp?.role || '').toLowerCase();
      const dept = String(emp?.department || '').toLowerCase();
      return role === 'client' || dept === 'client';
    }

    function isMdoEmployee(emp) {
      const blob = empRoleBlob(emp);
      return /\bmdo\b/.test(blob) || blob.includes('mdo office');
    }

    function isHeadEmployee(emp) {
      if (isMdoEmployee(emp) || isClientEmployee(emp)) return false;
      const role = String(emp?.role || '').toLowerCase();
      if (role === 'head' || emp?.is_head) return true;
      const des = String(emp?.designation || '').toLowerCase().trim();
      if (des === 'head' || des === 'project head' || des === 'site head') return true;
      return /project head|site head/.test(empRoleBlob(emp));
    }

    function isSitePeopleEmployee(emp) {
      if (isMdoEmployee(emp) || isClientEmployee(emp)) return false;
      const blob = empRoleBlob(emp);
      if (/site engineer|site incharge|site coordinator|site execution|team leader|\bsite\b/.test(blob)) return true;
      if (emp?.site_name || parseEmployeeSites(emp).length) return true;
      return false;
    }

    function isCoordinatorEmployee(emp) {
      if (isMdoEmployee(emp) || isClientEmployee(emp)) return false;
      const blob = empRoleBlob(emp);
      return /co-?ordinator|coordinator/.test(blob);
    }

    function isEnggDivisionEmployee(emp) {
      if (isClientEmployee(emp)) return false;
      const dept = String(emp?.department || '').toLowerCase().replace(/[^a-z]/g, '');
      if (dept === 'enggdivision' || dept === 'engineeringdivision') return true;
      const blob = empRoleBlob(emp);
      return /engg\.?\s*division|engineering\s*division/.test(blob);
    }

    function isAdminEmployee(emp) {
      if (isClientEmployee(emp)) return false;
      const role = String(emp?.role || '').toLowerCase().trim();
      return role === 'admin';
    }

    function isPcEmployee(emp) {
      if (isClientEmployee(emp)) return false;
      const role = String(emp?.role || '').toLowerCase().trim();
      const des = String(emp?.designation || '').toLowerCase().trim();
      if (role === 'pc' || des === 'pc') return true;
      const blob = `${role} ${des}`;
      if (/\bpc\b/.test(blob)) return true;
      if (blob.includes('process controller')) return true;
      return false;
    }

    function keepSelected(list, employees, keepId) {
      const keepIds = (Array.isArray(keepId) ? keepId : [keepId]).filter(Boolean);
      const extras = keepIds
        .filter((id) => !list.some((employee) => employee.id === id))
        .map((id) => (employees || []).find((employee) => employee.id === id))
        .filter(Boolean);
      return [...extras, ...list];
    }

    /** Site engineer: all site people + heads (no MDO). */
    function siteEngineerOptions(employees, keepId) {
      const list = (employees || []).filter((e) => isSitePeopleEmployee(e) || isHeadEmployee(e));
      return keepSelected(list, employees, keepId);
    }

    /** Co-ordinator: site engineer portal staff only (no MDO/client). */
    function siteCoordinatorOptions(employees, keepId) {
      const list = (employees || []).filter(
        (e) => !isMdoEmployee(e) && !isClientEmployee(e) && isSitePortalOnlyStaff(e)
      );
      return keepSelected(list, employees, keepId);
    }

    /** Back office responsible person: Engg. Division users only. */
    function siteBackOfficeOptions(employees, keepId) {
      const list = (employees || []).filter(isEnggDivisionEmployee);
      return keepSelected(list, employees, keepId);
    }

    /** Office head: Admin users only. */
    function siteOfficeHeadOptions(employees, keepId) {
      const list = (employees || []).filter(isAdminEmployee);
      return keepSelected(list, employees, keepId);
    }

    /** Site incharge (Head slot): heads only (no MDO). */
    function siteInchargeOptions(employees, keepId) {
      const list = (employees || []).filter((e) => isHeadEmployee(e));
      return keepSelected(list, employees, keepId);
    }

    function fillSitePeopleDropdowns(employees, keep = {}) {
      const emps = employees || state.master.employees || [];
      const teamLeaderIds = keep.team_leader_ids ??
        (keep.site_engineer_id ? [keep.site_engineer_id] : selectedValues(els.siteIncharge));
      const siteInchargeId = keep.site_incharge_id || els.siteEngineer?.value || '';
      fillSelect(els.siteEngineer, siteInchargeOptions(emps, siteInchargeId), {
        placeholder: 'Select team leader / project head', labelKey: 'full_name',
      });
      fillSelect(els.siteCoordinator, siteCoordinatorOptions(emps, keep.coordinator_id), {
        placeholder: 'Select coordinator', labelKey: 'full_name',
      });
      fillMultiSelect(els.siteIncharge, siteEngineerOptions(emps, teamLeaderIds), teamLeaderIds);
      fillSelect(els.siteBackOfficeResponsible, siteBackOfficeOptions(emps, keep.back_office_responsible_id), {
        placeholder: 'Select responsible person', labelKey: 'full_name',
      });
      fillSelect(els.siteProjectOfficeHead, siteOfficeHeadOptions(emps, keep.project_office_head_id), {
        placeholder: 'Select office head', labelKey: 'full_name',
      });
      fillSitePcDropdown(emps, keep.pc_id);
      if (siteInchargeId && els.siteEngineer) els.siteEngineer.value = siteInchargeId;
      if (keep.coordinator_id && els.siteCoordinator) els.siteCoordinator.value = keep.coordinator_id;
      if (keep.back_office_responsible_id && els.siteBackOfficeResponsible) {
        els.siteBackOfficeResponsible.value = keep.back_office_responsible_id;
      }
      if (keep.project_office_head_id && els.siteProjectOfficeHead) {
        els.siteProjectOfficeHead.value = keep.project_office_head_id;
      }
      if (keep.pc_id && els.sitePc) els.sitePc.value = keep.pc_id;
    }

    function fillSitePcDropdown(employees, keepId) {
      const pcs = keepSelected((employees || []).filter(isPcEmployee), employees, keepId);
      fillSelect(els.sitePc, pcs, { placeholder: 'Select PC', labelKey: 'full_name' });
    }

    let siteAssignmentsLoadId = 0;
    let currentSiteFrequencyRow = null;
    const siteAssignmentRoleFields = [
      { key: 'team_leader', fieldId: 'site-engineer', label: 'Team Leader / Project Head' },
      { key: 'coordinator', fieldId: 'site-coordinator', label: 'Coordinator' },
      { key: 'site-engineer', fieldId: 'site-incharge', label: 'Site engineer' },
      { key: 'back-office', fieldId: 'site-back-office-responsible', label: 'Back office responsible person' },
      { key: 'office-head', fieldId: 'site-project-office-head', label: 'Office head' },
      { key: 'pc', fieldId: 'site-pc', label: 'PC' },
    ];

    function getCurrentSiteAssignmentRoles() {
      return siteAssignmentRoleFields.flatMap((role) => {
        const select = document.getElementById(role.fieldId);
        const options = [...(select?.selectedOptions || [])].filter((option) => option.value);
        if (!options.length) {
          return [{ ...role, userId: '', employeeName: '', optionKey: `${role.key}:unassigned` }];
        }
        return options.map((option) => ({
          ...role,
          userId: option.value,
          employeeName: option.textContent.trim(),
          optionKey: `${role.key}:${option.value}`,
        }));
      });
    }

    function getSelectedSiteAssignmentRoles(row) {
      const selectedKeys = new Set(
        [...row.querySelectorAll('.site-assignment-role-option input[data-role-key]:checked')]
          .map((input) => input.dataset.roleKey)
      );
      return getCurrentSiteAssignmentRoles().filter((role) => selectedKeys.has(role.optionKey) && role.userId);
    }

    function updateSiteAssignmentRoleSummary(dropdown, roles) {
      const selectedKeys = new Set(
        [...dropdown.querySelectorAll('input[data-role-key]:checked')]
          .map((input) => input.dataset.roleKey)
      );
      const selectedRoles = roles.filter((role) => selectedKeys.has(role.optionKey) && role.userId);
      const summary = dropdown.querySelector('summary');
      if (summary) {
        summary.textContent = selectedRoles.length
          ? `${selectedRoles.length} person${selectedRoles.length === 1 ? '' : 's'} selected`
          : 'Select site people';
      }

      const chips = dropdown.parentElement?.querySelector('.site-assignment-role-chips');
      if (!chips) return;
      chips.replaceChildren();
      selectedRoles.forEach((role) => {
        const chip = document.createElement('span');
        chip.className = 'site-assignment-role-chip';
        chip.textContent = `${role.label} — ${role.employeeName}`;
        chips.appendChild(chip);
      });
      chips.hidden = !selectedRoles.length;
    }

    function renderSiteAssignmentRoleOptions(dropdown, roles, selectedRoleKeys = []) {
      const options = dropdown.querySelector('.site-assignment-role-options');
      if (!options) return;
      const selected = new Set(selectedRoleKeys);
      options.replaceChildren();
      roles.forEach((role) => {
        const label = document.createElement('label');
        label.className = 'site-assignment-role-option';
        if (!role.userId) label.classList.add('is-unavailable');
        label.dataset.searchName = `${role.label} ${role.employeeName}`.toLowerCase();
        const option = document.createElement('input');
        option.type = 'checkbox';
        option.checked = !!role.userId && selected.has(role.optionKey);
        option.disabled = !role.userId;
        option.dataset.roleKey = role.optionKey;
        option.setAttribute('aria-label', `${role.label} — ${role.employeeName || 'not assigned'}`);
        const name = document.createElement('span');
        name.textContent = role.employeeName ? `${role.label} — ${role.employeeName}` : role.label;
        if (!role.userId) {
          name.title = 'Choose a person for this role on the site form first.';
          name.classList.add('site-assignment-role-unavailable');
        }
        label.append(option, name);
        options.appendChild(label);
      });
      updateSiteAssignmentRoleSummary(dropdown, roles);
    }

    function refreshSiteAssignmentRoleDropdowns() {
      const roles = getCurrentSiteAssignmentRoles();
      document.querySelectorAll('.site-assignment-role-dropdown').forEach((dropdown) => {
        const selectedKeys = [...dropdown.querySelectorAll('input[data-role-key]:checked')]
          .map((input) => input.dataset.roleKey);
        renderSiteAssignmentRoleOptions(dropdown, roles, selectedKeys);
      });
    }

    function getSiteWeeklyFrequencyLabel(frequencyDays) {
      const schedule = String(frequencyDays || '').match(/^days:([0-6](?:,[0-6])*)[;]interval:(\d+)$/);
      if (schedule) {
        const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const days = schedule[1].split(',').map(Number).map((day) => dayNames[day]).join(', ');
        return `Weekly (${days}; every ${schedule[2]} days)`;
      }
      const legacyInterval = String(frequencyDays || '').match(/^every:(\d+)$/);
      return legacyInterval ? `Weekly (every ${legacyInterval[1]} days)` : 'Weekly';
    }

    function renderSiteDeliverableAssignments(container, deliverables, employees, assignments) {
      container.replaceChildren();
      container.dataset.state = 'loaded';

      const wrap = document.createElement('div');
      wrap.className = 'site-assignment-table-wrap';
      const table = document.createElement('table');
      table.className = 'site-assignment-table';
      table.innerHTML = `
        <thead>
          <tr>
            <th>Deliverable</th>
            <th>Role</th>
            <th>Assignment</th>
            <th>Frequency</th>
          </tr>
        </thead>
      `;
      const tbody = document.createElement('tbody');

      if (!deliverables.length) {
        const row = document.createElement('tr');
        const cell = document.createElement('td');
        cell.colSpan = 4;
        cell.className = 'site-assignment-empty';
        cell.textContent = 'No deliverables available. Add them from Manage deliverables.';
        row.appendChild(cell);
        tbody.appendChild(row);
      } else {
        deliverables.forEach((deliverable) => {
          const row = document.createElement('tr');
          row.dataset.deliverableId = deliverable.id;
          const deliverableCell = document.createElement('td');
          deliverableCell.textContent = deliverable.name || '—';

          const deliverableAssignments = (assignments || [])
            .filter((assignment) => assignment.deliverable_id === deliverable.id);
          const assignedUserIds = deliverableAssignments.map((assignment) => assignment.user_id);
          const savedSchedule = deliverableAssignments.find((assignment) => assignment.frequency);
          const roles = getCurrentSiteAssignmentRoles();
          const currentRoleUserIds = new Set(roles.map((role) => role.userId).filter(Boolean));
          if (savedSchedule) {
            row.dataset.frequency = savedSchedule.frequency || '';
            row.dataset.frequencyDays = savedSchedule.frequency_days || '';
            row.dataset.startDate = savedSchedule.start_date || '';
            row.dataset.endDate = savedSchedule.end_date || '';
            row.dataset.taskDescription = savedSchedule.task_description || deliverable.name || '';
          }
          const employeeIds = new Set(employees.map((employee) => employee.id));
          const selectedRoleKeys = roles
            .filter((role) => role.userId && assignedUserIds.includes(role.userId))
            .map((role) => role.optionKey);
          const preservedUserIds = assignedUserIds.filter((userId) => !employeeIds.has(userId));
          const roleCell = document.createElement('td');
          if (roles.length) {
            const dropdown = document.createElement('details');
            dropdown.className = 'site-assignment-role-dropdown';
            const summary = document.createElement('summary');
            const options = document.createElement('div');
            options.className = 'site-assignment-role-options';
            const chips = document.createElement('div');
            chips.className = 'site-assignment-role-chips';
            chips.setAttribute('aria-label', 'Selected site roles');
            dropdown.append(summary, options);
            dropdown.addEventListener('change', () =>
              updateSiteAssignmentRoleSummary(dropdown, getCurrentSiteAssignmentRoles())
            );
            renderSiteAssignmentRoleOptions(dropdown, roles, selectedRoleKeys);
            roleCell.append(dropdown, chips);
            updateSiteAssignmentRoleSummary(dropdown, roles);
          } else {
            roleCell.textContent = 'No site roles available';
          }
          const unmatchedAssignedIds = assignedUserIds.filter((userId) =>
            !currentRoleUserIds.has(userId) && employees.some((employee) => employee.id === userId)
          );
          if (unmatchedAssignedIds.length) {
            const note = document.createElement('p');
            note.className = 'site-assignment-role-note';
            note.textContent = 'Some saved assignees do not match a current site role. Selecting roles will replace them.';
            roleCell.appendChild(note);
          }

          const checkboxCell = document.createElement('td');
          const checkbox = document.createElement('input');
          checkbox.type = 'checkbox';
          checkbox.className = 'site-assignment-enabled';
          checkbox.checked = assignedUserIds.length > 0;
          row.dataset.preservedUserIds = preservedUserIds.join(',');
          checkbox.setAttribute('aria-label', `Enable assignments for ${deliverable.name || 'deliverable'}`);
          checkboxCell.appendChild(checkbox);

          const frequencyCell = document.createElement('td');
          const frequencyButton = document.createElement('button');
          frequencyButton.type = 'button';
          frequencyButton.className = 'site-frequency-button';
          const savedMonthInterval = savedSchedule?.frequency === 'After every N months'
            ? savedSchedule.frequency_days
            : '';
          frequencyButton.textContent = savedSchedule?.frequency
            ? `Frequency: ${savedSchedule.frequency === 'Weekly'
              ? getSiteWeeklyFrequencyLabel(savedSchedule.frequency_days)
              : savedMonthInterval
                ? `${savedSchedule.frequency} (N=${savedMonthInterval})`
                : savedSchedule.frequency}`
            : 'Frequency';
          frequencyButton.title = 'Set recurring task frequency';
          frequencyButton.addEventListener('click', () => openSiteFrequencyPopup(row, deliverable));
          frequencyCell.appendChild(frequencyButton);
          row.append(deliverableCell, roleCell, checkboxCell, frequencyCell);
          tbody.appendChild(row);
        });
      }

      table.appendChild(tbody);
      wrap.appendChild(table);
      container.appendChild(wrap);
    }

    const projectStartWindowFrequency = 'Within 1.5 month of project start';

    function addDaysToDateInput(dateValue, days) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateValue || '')) return '';
      const date = new Date(`${dateValue}T00:00:00.000Z`);
      date.setUTCDate(date.getUTCDate() + days);
      return date.toISOString().slice(0, 10);
    }

    function getSiteAssignmentScheduleDates(row) {
      if (row.dataset.frequency === projectStartWindowFrequency) {
        const projectStart = document.getElementById('site-start')?.value || '';
        return {
          startDate: projectStart,
          endDate: addDaysToDateInput(projectStart, 45),
        };
      }
      return {
        startDate: row.dataset.startDate || '',
        endDate: row.dataset.endDate || null,
      };
    }

    function syncSiteFrequencyFields() {
      const frequency = document.getElementById('site-frequency-select')?.value || '';
      const weeklyField = document.getElementById('site-frequency-weekly-days');
      const monthlyField = document.getElementById('site-frequency-monthly-days');
      const projectWindowNote = document.getElementById('site-frequency-project-window-note');
      const afterMonthsField = document.getElementById('site-frequency-after-months-field');
      const startInput = document.getElementById('site-frequency-start');
      const endInput = document.getElementById('site-frequency-end');
      const isProjectStartWindow = frequency === projectStartWindowFrequency;
      const isAfterEveryNMonths = frequency === 'After every N months';
      if (weeklyField) weeklyField.hidden = frequency !== 'Weekly';
      if (monthlyField) monthlyField.hidden = frequency !== 'Monthly';
      if (projectWindowNote) projectWindowNote.hidden = !isProjectStartWindow;
      if (afterMonthsField) afterMonthsField.hidden = !isAfterEveryNMonths;
      if (startInput) startInput.disabled = isProjectStartWindow;
      if (endInput) endInput.disabled = isProjectStartWindow;
      if (isProjectStartWindow) {
        const projectStart = document.getElementById('site-start')?.value || '';
        if (startInput) startInput.value = projectStart;
        if (endInput) endInput.value = addDaysToDateInput(projectStart, 45);
      }
    }

    function openSiteFrequencyPopup(row, deliverable) {
      const popup = document.getElementById('site-frequency-popup');
      const employeeList = document.getElementById('site-frequency-employees');
      const selectedRoles = getSelectedSiteAssignmentRoles(row);
      const selectedNames = selectedRoles.map((role) => `${role.label} — ${role.employeeName}`);
      if (!selectedRoles.length && !(row.dataset.preservedUserIds || '').trim()) {
        showToast('Select at least one available site role for this deliverable first.', 'error');
        return;
      }

      currentSiteFrequencyRow = row;
      employeeList.replaceChildren();
      selectedNames.forEach((name) => {
        const chip = document.createElement('span');
        chip.className = 'site-frequency-employee-chip';
        chip.textContent = name;
        employeeList.appendChild(chip);
      });
      if (!selectedNames.length) {
        const preserved = document.createElement('span');
        preserved.className = 'site-frequency-employee-chip';
        preserved.textContent = 'Previously assigned person(s)';
        employeeList.appendChild(preserved);
      }

      document.getElementById('site-frequency-project').value =
        document.getElementById('site-name')?.value.trim() || '';
      document.getElementById('site-frequency-description').value =
        row.dataset.taskDescription || deliverable.name || '';
      document.getElementById('site-frequency-select').value = row.dataset.frequency || '';
      document.getElementById('site-frequency-start').value =
        row.dataset.startDate || document.getElementById('site-start')?.value || '';
      document.getElementById('site-frequency-end').value = row.dataset.endDate || '';
      document.getElementById('site-frequency-form-message').hidden = true;

      const savedWeeklySchedule = row.dataset.frequencyDays?.match(/^days:([0-6](?:,[0-6])*)[;]interval:(\d+)$/);
      const savedWeeklyInterval = row.dataset.frequencyDays?.match(/^every:(\d+)$/);
      const intervalDays = Number(savedWeeklySchedule?.[2] || savedWeeklyInterval?.[1] || 7);
      const weeklyStartDate = row.dataset.startDate || document.getElementById('site-start')?.value || '';
      const legacyStartWeekday = /^\d{4}-\d{2}-\d{2}$/.test(weeklyStartDate)
        ? new Date(`${weeklyStartDate}T00:00:00.000Z`).getUTCDay()
        : null;
      const weeklyDays = row.dataset.frequency === 'Weekly'
        ? savedWeeklySchedule
          ? savedWeeklySchedule[1].split(',').map(Number)
          : savedWeeklyInterval && legacyStartWeekday !== null
            ? [legacyStartWeekday]
            : row.dataset.frequencyDays && !savedWeeklyInterval
              ? row.dataset.frequencyDays.split(',').map(Number)
              : []
        : [];
      document.getElementById('site-frequency-weekly-interval-days').value =
        intervalDays === 15 ? '15' : '7';
      document.querySelectorAll('#site-frequency-weekly-days input[type="checkbox"]').forEach((checkbox) => {
        checkbox.checked = weeklyDays.includes(Number(checkbox.value));
      });
      const monthlyParts = row.dataset.frequency === 'Monthly'
        ? (row.dataset.frequencyDays || '').split('-').map(Number)
        : [];
      document.getElementById('site-frequency-monthly-from').value = String(monthlyParts[0] || 1);
      document.getElementById('site-frequency-monthly-to').value = String(monthlyParts[1] || monthlyParts[0] || 1);
      document.getElementById('site-frequency-after-months').value =
        row.dataset.frequency === 'After every N months' ? row.dataset.frequencyDays || '' : '';
      syncSiteFrequencyFields();
      popup.hidden = false;
    }

    function saveSiteFrequencyPopup() {
      const formMessage = document.getElementById('site-frequency-form-message');
      formMessage.hidden = true;
      const frequency = document.getElementById('site-frequency-select').value;
      const description = document.getElementById('site-frequency-description').value.trim();
      const showError = (message) => {
        formMessage.textContent = message;
        formMessage.hidden = false;
      };

      if (!frequency) return showError('Please select a frequency.');
      if (!description) return showError('Please enter a task description.');
      const isProjectStartWindow = frequency === projectStartWindowFrequency;
      const projectStart = document.getElementById('site-start')?.value || '';
      if (isProjectStartWindow && !projectStart) {
        return showError('Set the project start date before assigning this frequency.');
      }
      const startDate = isProjectStartWindow
        ? projectStart
        : document.getElementById('site-frequency-start').value;
      const endDate = isProjectStartWindow
        ? addDaysToDateInput(projectStart, 45)
        : document.getElementById('site-frequency-end').value || null;
      if (isProjectStartWindow) {
        document.getElementById('site-frequency-start').value = startDate;
        document.getElementById('site-frequency-end').value = endDate;
      }
      if (!startDate) return showError('Please select a start date.');
      if (endDate && endDate < startDate) return showError('End date must be on or after the start date.');

      let frequencyDays = '';
      if (frequency === 'Weekly') {
        const days = [...document.querySelectorAll('#site-frequency-weekly-days input[type="checkbox"]:checked')]
          .map((checkbox) => Number(checkbox.value));
        if (!days.length) return showError('Please select at least one day.');
        const intervalDays = Number(document.getElementById('site-frequency-weekly-interval-days').value);
        if (![7, 15].includes(intervalDays)) return showError('Choose a repeat interval of 7 or 15 days.');
        frequencyDays = `days:${days.join(',')};interval:${intervalDays}`;
      }
      if (frequency === 'Monthly') {
        const from = Number(document.getElementById('site-frequency-monthly-from').value);
        const to = Number(document.getElementById('site-frequency-monthly-to').value);
        if (to < from) return showError('The “To” day must be on or after the “From” day.');
        frequencyDays = from === to ? String(from) : `${from}-${to}`;
      }
      if (frequency === 'After every N months') {
        const intervalValue = document.getElementById('site-frequency-after-months').value.trim();
        if (!/^[1-9]\d{0,2}$/.test(intervalValue) || Number(intervalValue) > 120) {
          return showError('Enter a whole-number repeat interval from 1 to 120 months.');
        }
        frequencyDays = String(Number(intervalValue));
      }

      if (!currentSiteFrequencyRow) return showError('Select a deliverable before setting its frequency.');
      currentSiteFrequencyRow.dataset.frequency = frequency;
      currentSiteFrequencyRow.dataset.frequencyDays = frequencyDays;
      currentSiteFrequencyRow.dataset.startDate = startDate;
      currentSiteFrequencyRow.dataset.endDate = endDate || '';
      currentSiteFrequencyRow.dataset.taskDescription = description;
      const frequencyButton = currentSiteFrequencyRow.querySelector('.site-frequency-button');
      const frequencyLabel = frequency === 'Weekly'
        ? getSiteWeeklyFrequencyLabel(frequencyDays)
        : frequency === 'After every N months'
          ? `${frequency} (N=${frequencyDays})`
          : frequency;
      if (frequencyButton) frequencyButton.textContent = `Frequency: ${frequencyLabel}`;
      const assignmentMessage = document.getElementById('site-assignment-popup-message');
      if (assignmentMessage) assignmentMessage.hidden = true;
      document.getElementById('site-frequency-popup').hidden = true;
    }

    async function loadSiteDeliverableAssignments(site) {
      const container = document.getElementById('site-deliverable-assignment-table');
      if (!container) return;
      const requestId = ++siteAssignmentsLoadId;
      container.dataset.state = 'loading';
      container.innerHTML = '<p class="site-assignment-message">Loading deliverables and employees…</p>';

      try {
        const employeesRequest = state.master.employees?.length
          ? Promise.resolve(state.master.employees)
          : api('/master/employees');
        const [deliverables, assignments, employees] = await Promise.all([
          api('/sites/deliverables'),
          site?.id ? api(`/sites/${site.id}/deliverable-assignments`) : Promise.resolve([]),
          employeesRequest,
        ]);
        if (requestId !== siteAssignmentsLoadId) return;
        const activeEmployees = (employees || [])
          .filter((employee) => employee.is_active !== false && !isClientUserRow(employee));
        if (!state.master.employees?.length) state.master.employees = activeEmployees;
        renderSiteDeliverableAssignments(
          container,
          Array.isArray(deliverables) ? deliverables : [],
          activeEmployees,
          Array.isArray(assignments) ? assignments : [],
        );
      } catch (err) {
        if (requestId !== siteAssignmentsLoadId) return;
        container.dataset.state = 'error';
        container.innerHTML = '';
        const message = document.createElement('p');
        message.className = 'site-assignment-message site-assignment-error';
        message.textContent = err.message || 'Could not load deliverable assignments.';
        container.appendChild(message);
      }
    }

    function openSiteModal(site) {
      const assignmentPopup = document.getElementById('site-deliverable-assignment-popup');
      const frequencyPopup = document.getElementById('site-frequency-popup');
      if (assignmentPopup) assignmentPopup.hidden = true;
      if (frequencyPopup) frequencyPopup.hidden = true;
      els.siteForm?.reset();
      if (els.siteFormMsg) els.siteFormMsg.hidden = true;
      fillSitePeopleDropdowns(state.master.employees || [], site ? {
        team_leader_ids: site.team_leader_ids || (site.team_leader_id ? [site.team_leader_id] : []),
        site_engineer_id: site.site_engineer_id,
        coordinator_id: site.coordinator_id,
        site_incharge_id: site.site_incharge_id,
        back_office_responsible_id: site.back_office_responsible_id,
        project_office_head_id: site.project_office_head_id,
        pc_id: site.pc_id,
      } : {});
      fillSiteProjectTypeSelect(site?.project_type || '');
      if (site) {
        if (els.siteEditId) els.siteEditId.value = site.id;
        if (els.siteModalTitle) els.siteModalTitle.textContent = 'Edit site';
        if (els.siteFormSubmit) els.siteFormSubmit.textContent = 'Save changes';
        document.getElementById('site-client').value = site.client_name || '';
        document.getElementById('site-name').value = site.name || '';
        document.getElementById('site-type').value = site.project_type || '';
        document.getElementById('site-location').value = site.location || '';
        document.getElementById('site-start').value = dateInputValue(site.start_date);
        document.getElementById('site-end').value = dateInputValue(site.expected_end_date);
        document.getElementById('site-description').value = site.description || '';
      } else {
        if (els.siteEditId) els.siteEditId.value = '';
        if (els.siteModalTitle) els.siteModalTitle.textContent = 'Add new construction site';
        if (els.siteFormSubmit) els.siteFormSubmit.textContent = 'Add site';
      }
      updateSiteAssignmentSiteName();
      els.siteModal.hidden = false;
      loadSiteDeliverableAssignments(site);
    }

    function updateSiteAssignmentSiteName() {
      const siteName = document.getElementById('site-name')?.value.trim();
      const label = document.getElementById('site-assignment-site-name');
      if (label) label.textContent = `Site: ${siteName || 'Not selected'}`;
    }

    async function loadSites() {
      els.sitesTableBody.innerHTML = `<tr><td colspan="8" class="empty-state">Loading sites…</td></tr>`;
      try {
        // Manage sites shows inactive sites too; every other dropdown gets active sites only
        sitesCache = await api('/sites?include_inactive=1') || [];
        mergeSiteProjectTypesFromSites(sitesCache);
        fillSiteFilterOptions(sitesCache);
        applySitesFilter();
      }
      catch (err) { showToast(err.message, 'error'); }
    }

    function fillSiteFilterOptions(sites) {
      const typeSel = els.siteFilterType;
      const statusSel = els.siteFilterStatus;
      if (typeSel) {
        const prev = typeSel.value;
        const types = [...new Set((sites || []).map((s) => s.project_type).filter(Boolean))]
          .sort((a, b) => a.localeCompare(b));
        typeSel.innerHTML = '<option value="">All types</option>';
        types.forEach((t) => {
          const opt = document.createElement('option');
          opt.value = t;
          opt.textContent = t;
          typeSel.appendChild(opt);
        });
        if (prev && types.includes(prev)) typeSel.value = prev;
      }
      if (statusSel) {
        const prev = statusSel.value;
        const statuses = [...new Set((sites || []).map((s) => s.status).filter(Boolean))];
        if (!statuses.some((status) => status.toLowerCase() === 'planning')) statuses.push('Planning');
        statuses.sort((a, b) => a.localeCompare(b));
        statusSel.innerHTML = '<option value="">All statuses</option>';
        statuses.forEach((st) => {
          const opt = document.createElement('option');
          opt.value = st;
          opt.textContent = st;
          statusSel.appendChild(opt);
        });
        const matchingStatus = statuses.find((status) => status.toLowerCase() === prev.toLowerCase());
        if (matchingStatus) statusSel.value = matchingStatus;
      }
    }

    function getFilteredSites() {
      const q = (els.siteFilterQ?.value || '').trim().toLowerCase();
      const type = els.siteFilterType?.value || '';
      const status = els.siteFilterStatus?.value || '';
      return sitesCache.filter((site) => {
        if (type && String(site.project_type || '') !== type) return false;
        if (status && String(site.status || '') !== status) return false;
        if (q) {
          const hay = [
            site.name, site.client_name, site.location, site.project_type,
            site.status, site.site_incharge?.full_name
          ].map((x) => String(x || '').toLowerCase()).join(' ');
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    }

    function applySitesFilter() {
      const filtered = getFilteredSites();
      renderSitesTable(filtered);
      if (els.siteFilterCount) {
        const active = !!(els.siteFilterQ?.value?.trim() || els.siteFilterType?.value || els.siteFilterStatus?.value);
        if (active) {
          els.siteFilterCount.hidden = false;
          els.siteFilterCount.textContent = `Showing ${filtered.length} of ${sitesCache.length} sites`;
        } else {
          els.siteFilterCount.hidden = true;
        }
      }
    }

    async function loadProjectDeliverables() {
      if (!els.siteDeliverablesList) return;
      els.siteDeliverablesList.innerHTML = '<p class="site-deliverables-empty">Loading deliverables…</p>';
      try {
        const deliverables = await api('/sites/deliverables');
        els.siteDeliverablesList.innerHTML = '';
        if (!Array.isArray(deliverables) || !deliverables.length) {
          els.siteDeliverablesList.innerHTML = '<p class="site-deliverables-empty">No deliverables yet.</p>';
          return;
        }

        deliverables.forEach((deliverable) => {
          const row = document.createElement('div');
          row.className = 'site-deliverable-row';

          const input = document.createElement('input');
          input.type = 'text';
          input.value = deliverable.name || '';
          input.setAttribute('aria-label', 'Deliverable name');

          const save = document.createElement('button');
          save.type = 'button';
          save.className = 'site-deliverable-save';
          save.textContent = 'Save';
          save.addEventListener('click', async () => {
            const name = input.value.trim();
            if (!name) {
              showToast('Enter a deliverable name', 'error');
              input.focus();
              return;
            }
            save.disabled = true;
            try {
              await api(`/sites/deliverables/${deliverable.id}`, { method: 'PATCH', body: { name } });
              showToast('Deliverable updated', 'success');
              await loadProjectDeliverables();
            } catch (err) {
              showToast(err.message || 'Could not update deliverable', 'error');
              save.disabled = false;
            }
          });

          const remove = document.createElement('button');
          remove.type = 'button';
          remove.className = 'site-deliverable-delete';
          remove.textContent = 'Delete';
          remove.addEventListener('click', async () => {
            if (!confirm(`Delete deliverable "${deliverable.name}"?`)) return;
            remove.disabled = true;
            try {
              await api(`/sites/deliverables/${deliverable.id}`, { method: 'DELETE' });
              showToast('Deliverable deleted', 'success');
              await loadProjectDeliverables();
            } catch (err) {
              showToast(err.message || 'Could not delete deliverable', 'error');
              remove.disabled = false;
            }
          });

          row.append(input, save, remove);
          els.siteDeliverablesList.appendChild(row);
        });
      } catch (err) {
        els.siteDeliverablesList.innerHTML = '';
        const message = document.createElement('p');
        message.className = 'site-deliverables-error';
        message.textContent = err.message || 'Could not load deliverables.';
        els.siteDeliverablesList.appendChild(message);
      }
    }

    function openSiteDeliverables() {
      if (els.siteDeliverablesFormMsg) els.siteDeliverablesFormMsg.hidden = true;
      if (els.siteDeliverablesNames) els.siteDeliverablesNames.value = '';
      if (els.siteDeliverablesModal) els.siteDeliverablesModal.hidden = false;
      loadProjectDeliverables();
    }

    function closeSiteDeliverables() {
      if (els.siteDeliverablesModal) els.siteDeliverablesModal.hidden = true;
    }

    function clearSitesFilter() {
      if (els.siteFilterQ) els.siteFilterQ.value = '';
      if (els.siteFilterType) els.siteFilterType.value = '';
      if (els.siteFilterStatus) {
        const planning = [...els.siteFilterStatus.options]
          .find((option) => option.value.toLowerCase() === 'planning');
        els.siteFilterStatus.value = planning?.value || '';
      }
      applySitesFilter();
    }

    function renderSitesTable(sites) {
      if (!sites.length) {
        const emptyMsg = sitesCache.length ? 'No matching sites' : 'No sites yet';
        els.sitesTableBody.innerHTML = `<tr><td colspan="8" class="empty-state">${emptyMsg}</td></tr>`;
        return;
      }
      els.sitesTableBody.innerHTML = '';
      sites.forEach((site) => {
        const tr = document.createElement('tr');
        const isActive = site.is_active !== false;
        tr.innerHTML = `
          <td><strong style="font-weight:600">${escapeHtml(site.name)}</strong></td>
          <td>${escapeHtml(site.client_name ?? '—')}</td>
          <td>${escapeHtml(site.location ?? '—')}</td>
          <td>${escapeHtml(site.project_type ?? '—')}</td>
          <td><span class="pill pill-Pending">${escapeHtml(site.status)}</span></td>
          <td>${escapeHtml(site.site_incharge?.full_name ?? '—')}</td>
          <td class="site-active-cell"></td>
          <td class="row-actions"></td>
        `;
        const activeCell = tr.children[6];
        const activeBtn = document.createElement('button');
        activeBtn.type = 'button';
        activeBtn.textContent = isActive ? 'ACTIVE' : 'INACTIVE';
        activeBtn.style.cssText = [
          'display:inline-block',
          'padding:4px 14px',
          'border-radius:999px',
          'font-size:11px',
          'font-weight:600',
          'letter-spacing:0.06em',
          'cursor:pointer',
          isActive
            ? 'background:#ecfdf5;border:1px solid #6ee7b7;color:#047857'
            : 'background:#fef2f2;border:1px solid #fca5a5;color:#b91c1c',
        ].join(';');
        activeBtn.title = isActive
          ? 'Click to make inactive (hides this site from all dropdowns)'
          : 'Click to make active again';
        activeBtn.addEventListener('click', () => toggleSiteActive(site, activeBtn));
        activeCell.appendChild(activeBtn);
        const actionsCell = tr.children[7];
        const editBtn = document.createElement('button');
        editBtn.className = 'action-btn action-accept';
        editBtn.textContent = '✏️ Edit';
        editBtn.addEventListener('click', () => openSiteModal(site));
        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'action-btn action-reject'; deleteBtn.textContent = '🗑️ Delete';
        deleteBtn.addEventListener('click', () => deleteSite(site));
        actionsCell.appendChild(editBtn);
        actionsCell.appendChild(deleteBtn);
        els.sitesTableBody.appendChild(tr);
      });
    }
    els.siteFilterQ?.addEventListener('input', applySitesFilter);
    els.siteFilterType?.addEventListener('change', applySitesFilter);
    els.siteFilterStatus?.addEventListener('change', applySitesFilter);
    els.clearSiteFilters?.addEventListener('click', clearSitesFilter);

    async function toggleSiteActive(site, btn) {
      const makeActive = site.is_active === false;
      const verb = makeActive ? 'activate' : 'deactivate';
      btn.disabled = true;
      try {
        await api(`/sites/${site.id}`, { method: 'PATCH', body: { is_active: makeActive } });
        site.is_active = makeActive;
        applySitesFilter();
        loadMasterData();
        showToast(makeActive ? 'Site is active again' : 'Site made inactive', 'success');
      } catch (err) {
        showToast(err.message || `Could not ${verb} site`, 'error');
        btn.disabled = false;
      }
    }

    async function deleteSite(site) {
      if (!confirm(`Delete site "${site.name}"? This cannot be undone.`)) return;
      try {
        await api(`/sites/${site.id}`, { method: 'DELETE' });
        showToast('Site deleted', 'success'); loadSites(); loadMasterData();
      } catch (err) { showToast(err.message, 'error'); }
    }
    els.openAddSite?.addEventListener('click', () => openSiteModal(null));
    els.openSiteDeliverables?.addEventListener('click', openSiteDeliverables);
    document.getElementById('closeSiteDeliverables')?.addEventListener('click', closeSiteDeliverables);
    document.getElementById('cancelSiteDeliverables')?.addEventListener('click', closeSiteDeliverables);
    els.siteDeliverablesForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (els.siteDeliverablesFormMsg) els.siteDeliverablesFormMsg.hidden = true;
      const names = (els.siteDeliverablesNames?.value || '')
        .split(/\r?\n/)
        .map((name) => name.trim())
        .filter(Boolean);
      if (!names.length) {
        if (els.siteDeliverablesFormMsg) {
          els.siteDeliverablesFormMsg.textContent = 'Enter at least one deliverable name.';
          els.siteDeliverablesFormMsg.hidden = false;
        }
        return;
      }
      const submit = document.getElementById('saveSiteDeliverables');
      if (submit) submit.disabled = true;
      try {
        const created = await api('/sites/deliverables', { method: 'POST', body: { names } });
        if (els.siteDeliverablesNames) els.siteDeliverablesNames.value = '';
        showToast(`${Array.isArray(created) ? created.length : names.length} deliverable(s) added`, 'success');
        await loadProjectDeliverables();
      } catch (err) {
        if (els.siteDeliverablesFormMsg) {
          els.siteDeliverablesFormMsg.textContent = err.message || 'Could not add deliverables.';
          els.siteDeliverablesFormMsg.hidden = false;
        } else {
          showToast(err.message || 'Could not add deliverables', 'error');
        }
      } finally {
        if (submit) submit.disabled = false;
      }
    });
    document.getElementById('site-add-type')?.addEventListener('click', () => toggleInlineAdd('site-add-type-row'));
    document.getElementById('site-save-type')?.addEventListener('click', () => {
      const input = document.getElementById('site-new-type');
      const name = (input?.value || '').trim();
      if (!name) return showToast('Enter project type name', 'error');
      if (!siteProjectTypeOptions.some((t) => t.toLowerCase() === name.toLowerCase())) {
        siteProjectTypeOptions.push(name);
        siteProjectTypeOptions.sort((a, b) => a.localeCompare(b));
      }
      fillSiteProjectTypeSelect(name);
      if (input) input.value = '';
      const row = document.getElementById('site-add-type-row');
      if (row) row.hidden = true;
      showToast('Project type added', 'success');
    });
    const siteAssignmentPopup = document.getElementById('site-deliverable-assignment-popup');
    const siteFrequencyPopup = document.getElementById('site-frequency-popup');
    document.getElementById('openSiteAssignmentPopup')?.addEventListener('click', () => {
      updateSiteAssignmentSiteName();
      refreshSiteAssignmentRoleDropdowns();
      if (siteAssignmentPopup) siteAssignmentPopup.hidden = false;
    });
    document.getElementById('site-name')?.addEventListener('input', updateSiteAssignmentSiteName);
    siteAssignmentRoleFields.forEach((role) => {
      document.getElementById(role.fieldId)?.addEventListener('change', refreshSiteAssignmentRoleDropdowns);
    });
    document.getElementById('closeSiteAssignmentPopup')?.addEventListener('click', () => {
      if (siteAssignmentPopup) siteAssignmentPopup.hidden = true;
    });
    document.getElementById('doneSiteAssignmentPopup')?.addEventListener('click', () => {
      if (siteAssignmentPopup) siteAssignmentPopup.hidden = true;
    });
    siteAssignmentPopup?.addEventListener('click', (event) => {
      if (event.target === siteAssignmentPopup) siteAssignmentPopup.hidden = true;
    });
    document.getElementById('site-frequency-select')?.addEventListener('change', syncSiteFrequencyFields);
    document.getElementById('site-start')?.addEventListener('input', syncSiteFrequencyFields);
    document.getElementById('site-start')?.addEventListener('change', syncSiteFrequencyFields);
    document.getElementById('closeSiteFrequencyPopup')?.addEventListener('click', () => {
      if (siteFrequencyPopup) siteFrequencyPopup.hidden = true;
    });
    document.getElementById('cancelSiteFrequencyPopup')?.addEventListener('click', () => {
      if (siteFrequencyPopup) siteFrequencyPopup.hidden = true;
    });
    document.getElementById('saveSiteFrequencyPopup')?.addEventListener('click', saveSiteFrequencyPopup);
    siteFrequencyPopup?.addEventListener('click', (event) => {
      if (event.target === siteFrequencyPopup) siteFrequencyPopup.hidden = true;
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && siteFrequencyPopup && !siteFrequencyPopup.hidden) {
        siteFrequencyPopup.hidden = true;
      } else if (event.key === 'Escape' && siteAssignmentPopup && !siteAssignmentPopup.hidden) {
        siteAssignmentPopup.hidden = true;
      }
    });
    els.closeSiteModal?.addEventListener('click', () => {
      els.siteModal.hidden = true;
      if (siteAssignmentPopup) siteAssignmentPopup.hidden = true;
      if (siteFrequencyPopup) siteFrequencyPopup.hidden = true;
    });
    els.cancelSiteModal?.addEventListener('click', () => {
      els.siteModal.hidden = true;
      if (siteAssignmentPopup) siteAssignmentPopup.hidden = true;
      if (siteFrequencyPopup) siteFrequencyPopup.hidden = true;
    });
    els.siteForm?.addEventListener('submit', async (e) => {
      e.preventDefault(); els.siteFormMsg.hidden = true;
      if (!selectedValues(els.siteIncharge).length) {
        document.getElementById('site-incharge-picker')?.setAttribute('data-invalid', 'true');
        els.siteFormMsg.textContent = 'Select at least one site engineer.';
        els.siteFormMsg.hidden = false;
        document.getElementById('site-incharge-picker-toggle')?.focus();
        return;
      }
      const assignmentTable = document.getElementById('site-deliverable-assignment-table');
      if (assignmentTable?.dataset.state !== 'loaded') {
        els.siteFormMsg.textContent = 'Wait for deliverables and employees to load before saving.';
        els.siteFormMsg.hidden = false;
        return;
      }
      const assignmentRows = [...assignmentTable.querySelectorAll('tbody tr[data-deliverable-id]')];
      const enabledRows = assignmentRows.filter((row) => row.querySelector('.site-assignment-enabled')?.checked);
      const missingRoles = enabledRows.find((row) =>
        !getSelectedSiteAssignmentRoles(row).length && !(row.dataset.preservedUserIds || '').trim()
      );
      if (missingRoles) {
        const message = document.getElementById('site-assignment-popup-message');
        if (message) {
          message.textContent = `Select at least one site role or turn off assignment for "${missingRoles.cells[0]?.textContent || 'this deliverable'}".`;
          message.hidden = false;
        }
        if (siteAssignmentPopup) siteAssignmentPopup.hidden = false;
        return;
      }
      const missingSchedule = enabledRows.find((row) => {
        const selectedCount = getSelectedSiteAssignmentRoles(row).length;
        const hasPreserved = !!(row.dataset.preservedUserIds || '').trim();
        return (selectedCount || hasPreserved) && !row.dataset.frequency;
      });
      if (missingSchedule) {
        const message = document.getElementById('site-assignment-popup-message');
        if (message) {
          message.textContent = `Set a frequency for "${missingSchedule.cells[0]?.textContent || 'this deliverable'}" before saving the site.`;
          message.hidden = false;
        }
        if (siteAssignmentPopup) siteAssignmentPopup.hidden = false;
        return;
      }
      const editId = (els.siteEditId?.value || '').trim();
      const deliverableAssignments = enabledRows.flatMap((row) => {
        const scheduleDates = getSiteAssignmentScheduleDates(row);
        const userIds = [...new Set([
          ...getSelectedSiteAssignmentRoles(row).map((role) => role.userId),
          ...(row.dataset.preservedUserIds || '').split(',').filter(Boolean),
        ])];
        return userIds.map((userId) => ({
          deliverable_id: row.dataset.deliverableId,
          user_id: userId,
          frequency: row.dataset.frequency,
          frequency_days: row.dataset.frequencyDays || null,
          start_date: scheduleDates.startDate,
          end_date: scheduleDates.endDate,
          task_description: row.dataset.taskDescription,
        }));
      });
      const teamLeaderIds = selectedValues(els.siteIncharge);
      const body = {
        client_name: document.getElementById('site-client').value.trim(),
        name: document.getElementById('site-name').value.trim(),
        project_type: document.getElementById('site-type').value,
        location: document.getElementById('site-location').value.trim(),
        start_date: document.getElementById('site-start').value,
        expected_end_date: document.getElementById('site-end').value || null,
        site_engineer_id: teamLeaderIds[0] || '',
        team_leader_ids: teamLeaderIds,
        coordinator_id: els.siteCoordinator.value || null,
        site_incharge_id: els.siteEngineer.value || '',
        back_office_responsible_id: els.siteBackOfficeResponsible.value || null,
        project_office_head_id: els.siteProjectOfficeHead.value,
        pc_id: els.sitePc?.value || '',
        description: document.getElementById('site-description').value.trim(),
        deliverable_assignments: deliverableAssignments,
      };
      try {
        if (editId) {
          await api(`/sites/${editId}`, { method: 'PATCH', body });
          showToast('Site updated ✅', 'success');
          els.siteModal.hidden = true;
          if (siteAssignmentPopup) siteAssignmentPopup.hidden = true;
          if (siteFrequencyPopup) siteFrequencyPopup.hidden = true;
        } else {
          const created = await api('/sites', { method: 'POST', body });
          els.siteModal.hidden = true;
          if (siteAssignmentPopup) siteAssignmentPopup.hidden = true;
          if (siteFrequencyPopup) siteFrequencyPopup.hidden = true;
          showToast('Site added ✅', 'success');
          if (created?.client_login?.username && created?.client_login?.generated_password) {
            showCredsModal(created.client_login.username, created.client_login.generated_password, {
              title: 'Client login created ✅',
              note: 'Share these client portal login details — they won’t be shown again.',
            });
          } else {
            showToast('Site added, but client login was not created — add from Manage clients', 'error');
          }
        }
        loadSites(); loadMasterData();
      } catch (err) { els.siteFormMsg.textContent = err.message; els.siteFormMsg.hidden = false; }
    });

    // ─── Manage Clients ───────────────────────────────────────────────────────────
    function fillClientPeopleDropdowns(row, contacts = {}) {
      const list = state.master.employees || [];
      const head = row.querySelector('.client-site-head');
      const coordinator = row.querySelector('.client-site-coordinator');
      const pc = row.querySelector('.client-site-pc');
      fillSelect(head, list, { placeholder: 'Select head', labelKey: 'full_name' });
      fillSelect(coordinator, list, { placeholder: 'Select coordinator', labelKey: 'full_name' });
      fillSitePcDropdownFor(pc, list, matchEmployeeIdByName(list, contacts.pc_name));
      if (head) head.value = matchEmployeeIdByName(list, contacts.head_name);
      if (coordinator) coordinator.value = matchEmployeeIdByName(list, contacts.incharge_name);
      if (pc) pc.value = matchEmployeeIdByName(list, contacts.pc_name);
    }

    function fillSitePcDropdownFor(selectEl, employees, keepId) {
      const pcs = (employees || []).filter(isPcEmployee);
      if (keepId && !pcs.some((e) => e.id === keepId)) {
        const extra = (employees || []).find((e) => e.id === keepId);
        if (extra) pcs.unshift(extra);
      }
      fillSelect(selectEl, pcs, { placeholder: 'Select PC', labelKey: 'full_name' });
    }

    function matchEmployeeIdByName(employees, name) {
      const n = String(name || '').trim().toLowerCase();
      if (!n) return '';
      const hit = (employees || []).find((e) => String(e.full_name || '').trim().toLowerCase() === n);
      return hit?.id || '';
    }

    function updateClientSiteAssignmentOptions() {
      const rows = [...(els.clientSiteAssignments?.querySelectorAll('.client-site-assignment') || [])];
      rows.forEach((row) => {
        const select = row.querySelector('.client-site-select');
        const selectedElsewhere = new Set(rows
          .filter((other) => other !== row)
          .map((other) => other.querySelector('.client-site-select')?.value)
          .filter(Boolean));
        [...(select?.options || [])].forEach((option) => {
          option.disabled = !!option.value && option.value !== select.value && selectedElsewhere.has(option.value);
        });
        const removeButton = row.querySelector('.client-site-remove');
        if (removeButton) removeButton.disabled = rows.length <= 1;
      });
    }

    function addClientSiteAssignment(assignment = {}) {
      const container = els.clientSiteAssignments;
      if (!container) return;

      const row = document.createElement('div');
      row.className = 'client-site-assignment';
      row.innerHTML = `
        <div class="client-site-assignment-top">
          <div class="field">
            <label>Project / Site <span class="req">*</span></label>
            <select class="client-site-select" aria-label="Project or site" required></select>
          </div>
          <button type="button" class="ghost-btn-text client-site-remove">Remove site</button>
        </div>
        <div class="field-grid">
          <div class="field">
            <label>Head <span class="req">*</span></label>
            <select class="client-site-head" aria-label="Head for site" required></select>
          </div>
          <div class="field">
            <label>Co-ordinator <span class="req">*</span></label>
            <select class="client-site-coordinator" aria-label="Coordinator for site"></select>
          </div>
        </div>
        <div class="field">
          <label>PC <span class="req">*</span></label>
          <select class="client-site-pc" aria-label="PC for site" required></select>
        </div>
      `;

      const siteSelect = row.querySelector('.client-site-select');
      fillSelect(siteSelect, state.master.projects || [], {
        placeholder: 'Select project',
        labelKey: 'name',
        valueKey: 'name',
      });
      if (siteSelect) siteSelect.value = assignment.site_name || '';
      fillClientPeopleDropdowns(row, assignment.contacts || assignment);
      siteSelect?.addEventListener('change', updateClientSiteAssignmentOptions);
      row.querySelector('.client-site-remove')?.addEventListener('click', () => {
        row.remove();
        updateClientSiteAssignmentOptions();
      });
      container.appendChild(row);
      updateClientSiteAssignmentOptions();
    }

    function openClientModal(client) {
      els.clientForm?.reset();
      if (els.clientFormMsg) els.clientFormMsg.hidden = true;
      if (els.clientSiteAssignments) els.clientSiteAssignments.innerHTML = '';
      if (client) {
        if (els.clientEditId) els.clientEditId.value = client.id;
        if (els.clientModalTitle) els.clientModalTitle.textContent = 'Edit client';
        if (els.clientFormSubmit) els.clientFormSubmit.textContent = 'Save changes';
        if (els.clientCredsNote) els.clientCredsNote.textContent = 'Username stays the same. Use Reset password from the list if needed.';
        if (els.clientFullname) els.clientFullname.value = client.full_name || '';
        const names = parseEmployeeSites(client);
        const contactsBySite = client.site_contacts_by_site || [];
        names.forEach((siteName) => {
          const contacts = contactsBySite.find((site) =>
            String(site.site_name || '').trim().toLowerCase() === siteName.toLowerCase()
          ) || (siteName.toLowerCase() === String(client.site_name || '').trim().toLowerCase()
            ? client.site_contacts || {}
            : {});
          addClientSiteAssignment({ site_name: siteName, contacts });
        });
      } else {
        if (els.clientEditId) els.clientEditId.value = '';
        if (els.clientModalTitle) els.clientModalTitle.textContent = 'Add client';
        if (els.clientFormSubmit) els.clientFormSubmit.textContent = 'Add client';
        if (els.clientCredsNote) els.clientCredsNote.textContent = 'Username and password will be auto-generated after save.';
      }
      if (!els.clientSiteAssignments?.children.length) addClientSiteAssignment();
      if (els.clientModal) els.clientModal.hidden = false;
    }

    async function loadClients() {
      if (!els.clientsTableBody) return;
      els.clientsTableBody.innerHTML = `<tr><td colspan="8" class="empty-state">Loading clients…</td></tr>`;
      try {
        clientsCache = await api('/clients') || [];
        fillClientFilterOptions(clientsCache);
        applyClientsFilter();
      } catch (err) {
        showToast(err.message, 'error');
        els.clientsTableBody.innerHTML = `<tr><td colspan="8" class="empty-state">${escapeHtml(err.message)}</td></tr>`;
      }
    }

    function fillClientFilterOptions(clients) {
      const sel = els.clientFilterSite;
      if (!sel) return;
      const prev = sel.value;
      const sites = [...new Set((clients || []).flatMap(parseEmployeeSites))]
        .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
      sel.innerHTML = '<option value="">All projects</option>';
      sites.forEach((s) => {
        const opt = document.createElement('option');
        opt.value = s;
        opt.textContent = s;
        sel.appendChild(opt);
      });
      if (prev && sites.includes(prev)) sel.value = prev;
    }

    function getFilteredClients() {
      const q = (els.clientFilterQ?.value || '').trim().toLowerCase();
      const site = els.clientFilterSite?.value || '';
      const status = els.clientFilterStatus?.value || '';
      return clientsCache
        .filter((c) => {
          if (site && !parseEmployeeSites(c).includes(site)) return false;
          if (status === 'active' && c.is_active === false) return false;
          if (status === 'inactive' && c.is_active !== false) return false;
          if (q) {
            const contacts = (c.site_contacts_by_site || []).flatMap((siteContacts) => [
              siteContacts.head_name,
              siteContacts.incharge_name,
              siteContacts.pc_name,
            ]);
            const hay = [
              c.full_name, c.username, ...parseEmployeeSites(c), ...contacts,
            ].map((x) => String(x || '').toLowerCase()).join(' ');
            if (!hay.includes(q)) return false;
          }
          return true;
        })
        .sort((a, b) =>
          String(a.full_name || '').localeCompare(String(b.full_name || ''), undefined, { sensitivity: 'base' })
        );
    }

    function applyClientsFilter() {
      const filtered = getFilteredClients();
      renderClientsTable(filtered);
      if (els.clientFilterCount) {
        const active = !!(els.clientFilterQ?.value?.trim() || els.clientFilterSite?.value || els.clientFilterStatus?.value);
        if (active) {
          els.clientFilterCount.hidden = false;
          els.clientFilterCount.textContent = `Showing ${filtered.length} of ${clientsCache.length} clients`;
        } else {
          els.clientFilterCount.hidden = true;
        }
      }
    }

    function clearClientsFilter() {
      if (els.clientFilterQ) els.clientFilterQ.value = '';
      if (els.clientFilterSite) els.clientFilterSite.value = '';
      if (els.clientFilterStatus) els.clientFilterStatus.value = 'active';
      applyClientsFilter();
    }

    function renderClientsTable(clients) {
      if (!clients.length) {
        const emptyMsg = clientsCache.length ? 'No matching clients' : 'No clients yet';
        els.clientsTableBody.innerHTML = `<tr><td colspan="8" class="empty-state">${emptyMsg}</td></tr>`;
        return;
      }
      els.clientsTableBody.innerHTML = '';
      clients.forEach((c) => {
        const siteNames = parseEmployeeSites(c);
        const contactsBySite = c.site_contacts_by_site?.length
          ? c.site_contacts_by_site
          : [{ site_name: c.site_name, ...(c.site_contacts || {}) }];
        const contactCell = (key) => contactsBySite.map((siteContacts) =>
          `<div class="client-contact-site"><small>${escapeHtml(siteContacts.site_name || 'Site')}:</small> ${escapeHtml(siteContacts[key] || '—')}</div>`
        ).join('');
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td><strong style="font-weight:600">${escapeHtml(c.full_name || '—')}</strong></td>
          <td>${escapeHtml(c.username || '—')}</td>
          <td>${escapeHtml(siteNames.join(', ') || c.site_name || '—')}</td>
          <td>${contactCell('head_name')}</td>
          <td>${contactCell('incharge_name')}</td>
          <td>${contactCell('pc_name')}</td>
          <td></td>
          <td class="row-actions"></td>
        `;
        const statusCell = tr.children[6];
        const statusBtn = document.createElement('button');
        statusBtn.className = `status-toggle ${c.is_active === false ? 'inactive' : 'active'}`;
        statusBtn.textContent = c.is_active === false ? 'Inactive' : 'Active';
        statusBtn.title = 'Click to toggle. Inactive clients cannot open client portal.';
        statusBtn.addEventListener('click', () => toggleClientStatus(c));
        statusCell.appendChild(statusBtn);

        const actions = tr.children[7];
        const editBtn = document.createElement('button');
        editBtn.className = 'action-btn action-accept';
        editBtn.textContent = '✏️ Edit';
        editBtn.addEventListener('click', () => openClientModal(c));
        const resetBtn = document.createElement('button');
        resetBtn.className = 'action-btn action-start';
        resetBtn.textContent = '🔑 Reset password';
        resetBtn.addEventListener('click', () => resetClientPassword(c));
        actions.appendChild(editBtn);
        actions.appendChild(resetBtn);
        els.clientsTableBody.appendChild(tr);
      });
    }

    els.clientFilterQ?.addEventListener('input', applyClientsFilter);
    els.clientFilterSite?.addEventListener('change', applyClientsFilter);
    els.clientFilterStatus?.addEventListener('change', applyClientsFilter);
    els.clearClientFilters?.addEventListener('click', clearClientsFilter);

    async function toggleClientStatus(client) {
      const next = client.is_active === false;
      try {
        await api(`/clients/${client.id}`, { method: 'PATCH', body: { is_active: next } });
        client.is_active = next;
        applyClientsFilter();
        showToast(
          `${client.full_name} marked ${next ? 'active' : 'inactive'} ✅` +
          (next ? '' : ' — client portal login blocked'),
          'success'
        );
      } catch (err) { showToast(err.message, 'error'); }
    }

    async function resetClientPassword(client) {
      if (!confirm(`Reset password for ${client.full_name}?`)) return;
      try {
        const { generated_password } = await api(`/employees/${client.id}/reset-password`, { method: 'POST' });
        showCredsModal(client.username, generated_password, {
          title: 'Password reset ✅',
          note: 'Share the new password with the client — it won’t be shown again.',
        });
      } catch (err) { showToast(err.message, 'error'); }
    }

    els.openAddClient?.addEventListener('click', () => openClientModal(null));
    els.addClientSiteRow?.addEventListener('click', () => addClientSiteAssignment());
    els.closeClientModal?.addEventListener('click', () => { if (els.clientModal) els.clientModal.hidden = true; });
    els.cancelClientModal?.addEventListener('click', () => { if (els.clientModal) els.clientModal.hidden = true; });
    els.clientForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (els.clientFormMsg) els.clientFormMsg.hidden = true;
      const editId = (els.clientEditId?.value || '').trim();
      const sites = [...(els.clientSiteAssignments?.querySelectorAll('.client-site-assignment') || [])]
        .map((row) => ({
          site_name: row.querySelector('.client-site-select')?.value || '',
          head_id: row.querySelector('.client-site-head')?.value || '',
          coordinator_id: row.querySelector('.client-site-coordinator')?.value || '',
          pc_id: row.querySelector('.client-site-pc')?.value || '',
        }));
      const selectedSiteNames = sites.map((site) => site.site_name.toLowerCase());
      if (
        !sites.length ||
        sites.some((site) => !site.site_name || !site.head_id || !site.pc_id)
      ) {
        els.clientFormMsg.textContent = 'Select a site, Head and PC for every site.';
        els.clientFormMsg.hidden = false;
        return;
      }
      if (new Set(selectedSiteNames).size !== selectedSiteNames.length) {
        els.clientFormMsg.textContent = 'Each site can only be assigned once to this client.';
        els.clientFormMsg.hidden = false;
        return;
      }
      const body = {
        full_name: els.clientFullname?.value.trim() || '',
        sites,
      };
      try {
        if (editId) {
          await api(`/clients/${editId}`, { method: 'PATCH', body });
          showToast('Client updated ✅', 'success');
          if (els.clientModal) els.clientModal.hidden = true;
          loadClients();
        } else {
          const created = await api('/clients', { method: 'POST', body });
          if (els.clientModal) els.clientModal.hidden = true;
          showCredsModal(created.username, created.generated_password, {
            title: 'Client added ✅',
            note: 'Share these client portal login details — they won’t be shown again.',
          });
          loadClients();
        }
      } catch (err) {
        if (els.clientFormMsg) {
          els.clientFormMsg.textContent = err.message;
          els.clientFormMsg.hidden = false;
        } else showToast(err.message, 'error');
      }
    });

    // boot deferred to mountTaskflowApp

    // ─── RECURRING TASKS ──────────────────────────────────────────────────────────

    // Elem references (recurring modal)
    const recEls = {
      modal: () => document.getElementById('recurringModal'),
      modalTitle: () => document.getElementById('recurringModalTitle'),
      editId: () => document.getElementById('recurring-edit-id'),
      department: () => document.getElementById('rec-department'),
      employee: () => document.getElementById('rec-employee'),
      taskType: () => document.getElementById('rec-tasktype'),
      completionTimingField: () => document.getElementById('rec-completion-timing-field'),
      completionDuration: () => document.getElementById('rec-completion-duration'),
      completionUnit: () => document.getElementById('rec-completion-unit'),
      project: () => document.getElementById('rec-project'),
      description: () => document.getElementById('rec-description'),
      priority: () => document.getElementById('rec-priority'),
      weeklyField: () => document.getElementById('weeklyDaysField'),
      monthlyField: () => document.getElementById('monthlyDayField'),
      monthlyDay: () => document.getElementById('rec-monthly-day'),
      monthlyFrom: () => document.getElementById('rec-monthly-from'),
      monthlyTo: () => document.getElementById('rec-monthly-to'),
      startDate: () => document.getElementById('rec-start'),
      endDate: () => document.getElementById('rec-end'),
      checkpointsList: () => document.getElementById('checkpointsList'),
      formMsg: () => document.getElementById('recurringFormMsg'),
      saveBtn: () => document.getElementById('saveRecurringBtn'),
      openBtn: () => document.getElementById('openAddRecurring'),
      adminWrap: () => document.getElementById('adminRecurringWrap'),
      empWrap: () => document.getElementById('employeeRecurringWrap'),
      empList: () => document.getElementById('employeeRecurringList'),
      adminTable: () => document.getElementById('recurringTasksTableBody'),
      adminCards: () => document.getElementById('adminRecurringCards'),
      newTaskTypeRow: () => document.getElementById('recNewTaskTypeRow'),
      newTaskTypeInput: () => document.getElementById('recNewTaskTypeInput'),
      newTaskTypeSave: () => document.getElementById('recNewTaskTypeSave'),
      newTaskTypeCancel: () => document.getElementById('recNewTaskTypeCancel'),
      taskTypeMsg: () => document.getElementById('recTaskTypeMsg'),
    };

    let recurringSelectedFreq = '';
    let recurringSelectedWeeklyInterval = null;
    let adminRecurringRows = [];
    let employeeRecurringRows = [];
    const selectedAdminRecurringTaskIds = new Set();
    let visibleAdminRecurringTaskIds = [];

    function syncRecurringSelectionControls() {
      const selectedCount = selectedAdminRecurringTaskIds.size;
      const count = document.getElementById('recurringSelectedTaskCount');
      const deleteButton = document.getElementById('deleteSelectedRecurringTasks');
      const selectVisible = document.getElementById('selectVisibleRecurringTasks');
      if (count) count.textContent = `${selectedCount} selected`;
      if (deleteButton) deleteButton.disabled = selectedCount === 0;
      if (selectVisible) {
        const selectedVisibleCount = visibleAdminRecurringTaskIds
          .filter((id) => selectedAdminRecurringTaskIds.has(id)).length;
        selectVisible.checked = visibleAdminRecurringTaskIds.length > 0 &&
          selectedVisibleCount === visibleAdminRecurringTaskIds.length;
        selectVisible.indeterminate = selectedVisibleCount > 0 &&
          selectedVisibleCount < visibleAdminRecurringTaskIds.length;
        selectVisible.disabled = visibleAdminRecurringTaskIds.length === 0;
      }
      document.querySelectorAll('.admin-recurring-task-select').forEach((checkbox) => {
        checkbox.checked = selectedAdminRecurringTaskIds.has(checkbox.value);
      });
    }

    function applyRecurringViewFilters(tasks, isAdmin) {
      const rows = Array.isArray(tasks) ? tasks : [];
      const getStatus = isAdmin
        ? (task) => task.is_active ? 'Active' : 'Inactive'
        : recurringInstanceFilterStatus;
      populateTaskListFilterOptions('recurring-filter', rows, getStatus);
      return applyTaskListFilters(rows, 'recurring-filter', {
        getStatus,
        getDate: (task) => String(isAdmin ? task.start_date || '' : task.due_date || '').slice(0, 10),
        searchFields: (task) => [
          task.description,
          task.project?.name,
          task.task_type?.name,
          task.assigned_to_user?.full_name,
          freqLabel(task),
        ],
      });
    }

    function renderCurrentRecurringView() {
      if (state.user.role === 'admin') {
        const rows = applyRecurringViewFilters(adminRecurringRows, true);
        visibleAdminRecurringTaskIds = rows.map((task) => String(task.id));
        renderAdminRecurringTable(rows);
        renderAdminRecurringCards(rows);
        syncRecurringSelectionControls();
      } else {
        const rows = applyRecurringViewFilters(employeeRecurringRows, false);
        renderEmployeeRecurringList(rows);
        renderEmployeeRecurringTable(rows);
      }
    }

    function syncRecurringFreqFields() {
      if (recEls.weeklyField()) recEls.weeklyField().hidden = recurringSelectedFreq !== 'Weekly';
      if (recEls.monthlyField()) recEls.monthlyField().hidden = recurringSelectedFreq !== 'Monthly';
    }

    function syncRecurringCompletionTimingField() {
      const selectedType = recEls.taskType()?.selectedOptions?.[0]?.textContent?.trim().toLowerCase();
      const isDeliverable = selectedType === 'deliverable';
      if (recEls.completionTimingField()) recEls.completionTimingField().hidden = isDeliverable;
      if (isDeliverable) {
        recEls.completionDuration().value = '';
        recEls.completionUnit().value = 'hours';
      }
    }

    function parseMonthlyDuration(raw, fallbackDay = 1) {
      const text = String(raw || '').trim();
      const rangeMatch = text.match(/^(\d{1,2})\s*-\s*(\d{1,2})$/);
      let from;
      let to;
      if (rangeMatch) {
        from = Number(rangeMatch[1]);
        to = Number(rangeMatch[2]);
      } else {
        const first = Number(text.split(',')[0].trim());
        from = first;
        to = first;
      }
      if (!Number.isFinite(from) || from < 1 || from > 31) from = fallbackDay;
      if (!Number.isFinite(to) || to < 1 || to > 31) to = from;
      from = Math.min(31, Math.max(1, Math.floor(from)));
      to = Math.min(31, Math.max(1, Math.floor(to)));
      if (to < from) {
        const swap = from;
        from = to;
        to = swap;
      }
      return { from, to };
    }

    function setMonthlyDurationFields(from, to) {
      const f = Math.min(31, Math.max(1, Number(from) || 1));
      let t = Math.min(31, Math.max(1, Number(to) || f));
      if (t < f) t = f;
      if (recEls.monthlyDay()) recEls.monthlyDay().value = String(f);
      if (recEls.monthlyFrom()) recEls.monthlyFrom().value = String(f);
      if (recEls.monthlyTo()) recEls.monthlyTo().value = String(t);
    }

    function initRecurringModal() {
      // Frequency buttons
      document.querySelectorAll('.freq-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('.freq-btn').forEach(b => b.classList.remove('selected'));
          btn.classList.add('selected');
          recurringSelectedFreq = btn.dataset.freq;
          if (recurringSelectedFreq !== 'Weekly') recurringSelectedWeeklyInterval = null;
          syncRecurringFreqFields();
          // Default monthly duration from start date (or keep 1–1)
          if (recurringSelectedFreq === 'Monthly') {
            const d = Number(String(recEls.startDate()?.value || '').slice(8, 10));
            const day = d >= 1 && d <= 31 ? d : Number(recEls.monthlyDay()?.value || 1) || 1;
            setMonthlyDurationFields(day, day);
          }
        });
      });
      recEls.startDate()?.addEventListener('change', () => {
        if (recurringSelectedFreq !== 'Monthly') return;
        const d = Number(String(recEls.startDate().value || '').slice(8, 10));
        if (d >= 1 && d <= 31) {
          // Only nudge "from" / day-of-month; keep existing "to" if still valid
          const to = Number(recEls.monthlyTo()?.value || d);
          setMonthlyDurationFields(d, Math.max(d, to));
        }
      });
      recEls.monthlyDay()?.addEventListener('change', () => {
        const day = Number(recEls.monthlyDay()?.value || 1);
        const to = Number(recEls.monthlyTo()?.value || day);
        setMonthlyDurationFields(day, Math.max(day, to));
      });
      recEls.monthlyFrom()?.addEventListener('change', () => {
        const from = Number(recEls.monthlyFrom()?.value || 1);
        const to = Number(recEls.monthlyTo()?.value || from);
        setMonthlyDurationFields(from, Math.max(from, to));
      });
      recEls.monthlyTo()?.addEventListener('change', () => {
        const from = Number(recEls.monthlyFrom()?.value || 1);
        const to = Number(recEls.monthlyTo()?.value || from);
        setMonthlyDurationFields(from, Math.max(from, to));
      });

      // Add checkpoint
      document.getElementById('addCheckpointBtn')?.addEventListener('click', () => {
        addCheckpointRow('');
      });

      // Save button
      recEls.saveBtn().addEventListener('click', saveRecurringTask);

      // Close/cancel
      document.getElementById('closeRecurringModal')?.addEventListener('click', closeRecurringModal);
      document.getElementById('cancelRecurringModal')?.addEventListener('click', closeRecurringModal);

      // Open Add button (admin only)
      recEls.openBtn().addEventListener('click', () => openRecurringModal(null));

      // Task type changed → either open the inline "add new" row, or
      // auto-load that type's saved checkpoint template.
      recEls.taskType().addEventListener('change', async () => {
        const taskTypeId = recEls.taskType().value;

        if (taskTypeId === '__add_new__') {
          recEls.taskTypeMsg().hidden = true;
          recEls.newTaskTypeInput().value = '';
          recEls.newTaskTypeRow().hidden = false;
          recEls.newTaskTypeInput().focus();
          // Reset selection back to placeholder so "+ Add new task type…"
          // doesn't stay selected as if it were a real task type.
          recEls.taskType().value = '';
          syncRecurringCompletionTimingField();
          return;
        }

        recEls.newTaskTypeRow().hidden = true;
        syncRecurringCompletionTimingField();
        if (!taskTypeId) return;

        const hasExisting = recEls.checkpointsList().children.length > 0;
        if (hasExisting) {
          const ok = confirm("Load this task type's saved checkpoints? This will replace the current checkpoint list.");
          if (!ok) return;
        }
        try {
          const template = await api(`/recurring-tasks/checkpoint-templates/${taskTypeId}`);
          recEls.checkpointsList().innerHTML = '';
          template
            .sort((a, b) => a.sort_order - b.sort_order)
            .forEach(cp => addCheckpointRow(cp.label));
        } catch (err) {
          showToast(err.message, 'error');
        }
      });

      recEls.newTaskTypeCancel().addEventListener('click', () => {
        recEls.newTaskTypeRow().hidden = true;
      });
      recEls.newTaskTypeSave().addEventListener('click', saveNewTaskTypeFromModal);
      recEls.newTaskTypeInput().addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); saveNewTaskTypeFromModal(); }
      });
    }

    // Adds a new task type from inside the recurring-task modal, then refreshes
    // every task-type dropdown in the app (including this modal's) and selects
    // the freshly created type so the admin can keep going without re-opening
    // the modal.
    async function saveNewTaskTypeFromModal() {
      const name = recEls.newTaskTypeInput().value.trim();
      recEls.taskTypeMsg().hidden = true;
      if (!name) {
        recEls.taskTypeMsg().textContent = 'Please enter a task type name';
        recEls.taskTypeMsg().hidden = false;
        return;
      }
      recEls.newTaskTypeSave().disabled = true;
      try {
        await api('/master/task-types', { method: 'POST', body: { name } });
        // Refresh master task types everywhere (admin add-task form, filters, this modal)
        const taskTypes = await api('/master/task-types');
        state.master.taskTypes = taskTypes;
        fillSelect(els.fTaskType, taskTypes, { placeholder: 'Select task type' });
        fillSelect(recEls.taskType(), taskTypes, {
          placeholder: 'Select Task Type',
          extraOption: { value: '__add_new__', label: '+ Add new task type…' }
        });
        const created = taskTypes.find(t => t.name === name);
        if (created) recEls.taskType().value = created.id;
        syncRecurringCompletionTimingField();
        recEls.newTaskTypeRow().hidden = true;
        showToast(`Task type "${name}" added ✅`, 'success');
      } catch (err) {
        recEls.taskTypeMsg().textContent = err.message;
        recEls.taskTypeMsg().hidden = false;
      } finally {
        recEls.newTaskTypeSave().disabled = false;
      }
    }

    function addCheckpointRow(value) {
      const list = recEls.checkpointsList();
      const row = document.createElement('div');
      row.className = 'checkpoint-row';
      row.innerHTML = `
        <input type="text" class="checkpoint-input" placeholder="Checkpoint label…" value="${escapeHtml(value)}" />
        <button type="button" class="ghost-btn-text cp-remove" style="color:#e53e3e">✕</button>
      `;
      row.querySelector('.cp-remove').addEventListener('click', () => row.remove());
      list.appendChild(row);
    }

    function getCheckpointValues() {
      return [...document.querySelectorAll('.checkpoint-input')]
        .map(i => i.value.trim())
        .filter(Boolean);
    }

    function openRecurringModal(task) {
      recurringSelectedWeeklyInterval = null;
      recEls.formMsg().hidden = true;
      recEls.checkpointsList().innerHTML = '';
      document.querySelectorAll('.freq-btn').forEach(b => b.classList.remove('selected'));
      if (recEls.weeklyField()) recEls.weeklyField().hidden = true;
      if (recEls.monthlyField()) recEls.monthlyField().hidden = true;
      recEls.newTaskTypeRow().hidden = true;
      recEls.taskTypeMsg().hidden = true;
      // uncheck all days
      document.querySelectorAll('#weeklyDaysField input[type=checkbox]').forEach(c => c.checked = false);
      if (recEls.monthlyDay()) recEls.monthlyDay().value = '1';
      if (recEls.monthlyFrom()) recEls.monthlyFrom().value = '1';
      if (recEls.monthlyTo()) recEls.monthlyTo().value = '1';
      recEls.completionDuration().value = '';
      recEls.completionUnit().value = 'hours';

      if (task) {
        // Edit mode
        recEls.modalTitle().textContent = '✏️ Edit Recurring Task';
        recEls.saveBtn().textContent = 'Save Changes';
        recEls.editId().value = task.id;
        recEls.description().value = task.description || '';
        recEls.priority().value = task.priority || 'Medium';
        recEls.startDate().value = task.start_date || '';
        recEls.endDate().value = task.end_date || '';
        if (task.department?.id) recEls.department().value = task.department.id;
        if (task.project?.id) recEls.project().value = task.project.id;
        if (task.task_type?.id) recEls.taskType().value = task.task_type.id;
        const completionDurationMinutes = Number(task.completion_duration_minutes);
        if (Number.isSafeInteger(completionDurationMinutes) && completionDurationMinutes > 0) {
          const useHours = completionDurationMinutes % 60 === 0;
          recEls.completionUnit().value = useHours ? 'hours' : 'minutes';
          recEls.completionDuration().value = String(useHours ? completionDurationMinutes / 60 : completionDurationMinutes);
        }
        if (task.assigned_to_user?.id) recEls.employee().value = task.assigned_to_user.id;
        // Frequency
        recurringSelectedFreq = task.frequency || '';
        const freqBtn = document.querySelector(`.freq-btn[data-freq="${recurringSelectedFreq}"]`);
        if (freqBtn) freqBtn.classList.add('selected');
        syncRecurringFreqFields();
        if (recurringSelectedFreq === 'Weekly') {
          const configured = (task.frequency_days || '').match(/^days:([0-6](?:,[0-6])*)[;]interval:(\d+)$/);
          const legacyInterval = (task.frequency_days || '').match(/^every:(\d+)$/);
          const days = configured
            ? configured[1].split(',').map(Number)
            : legacyInterval
              ? [new Date(`${task.start_date}T00:00:00.000Z`).getUTCDay()]
              : (task.frequency_days || '').split(',').map(Number);
          if (configured) recurringSelectedWeeklyInterval = Number(configured[2]);
          else if (legacyInterval) recurringSelectedWeeklyInterval = Number(legacyInterval[1]);
          document.querySelectorAll('#weeklyDaysField input[type=checkbox]').forEach(c => {
            c.checked = days.includes(Number(c.value));
          });
        }
        if (recurringSelectedFreq === 'Monthly') {
          const fallback = Number(String(task.start_date || '').slice(8, 10)) || 1;
          const { from, to } = parseMonthlyDuration(task.frequency_days, fallback);
          setMonthlyDurationFields(from, to);
        }
        // Checkpoints
        (task.checkpoints || [])
          .sort((a, b) => a.sort_order - b.sort_order)
          .forEach(cp => addCheckpointRow(cp.label));
        syncRecurringCompletionTimingField();
      } else {
        // Create mode
        recEls.modalTitle().textContent = '🔁 Create Recurring Task';
        recEls.saveBtn().textContent = 'Create Recurring Task';
        recEls.editId().value = '';
        recEls.description().value = '';
        recEls.department().value = '';
        recEls.employee().value = '';
        recEls.taskType().value = '';
        recEls.project().value = '';
        recEls.priority().value = 'Medium';
        recEls.startDate().value = '';
        recEls.endDate().value = '';
        recurringSelectedFreq = '';
        syncRecurringCompletionTimingField();
      }

      recEls.modal().hidden = false;
    }

    function closeRecurringModal() {
      recEls.modal().hidden = true;
    }

    async function saveRecurringTask() {
      recEls.formMsg().hidden = true;
      const editId = recEls.editId().value;

      if (!recEls.employee().value) {
        recEls.formMsg().textContent = 'Please select an employee'; recEls.formMsg().hidden = false; return;
      }
      if (!recEls.description().value.trim()) {
        recEls.formMsg().textContent = 'Please enter a task description'; recEls.formMsg().hidden = false; return;
      }
      if (!recurringSelectedFreq) {
        recEls.formMsg().textContent = 'Please select a frequency'; recEls.formMsg().hidden = false; return;
      }
      if (!recEls.startDate().value) {
        recEls.formMsg().textContent = 'Please select a start date'; recEls.formMsg().hidden = false; return;
      }

      const rawCompletionDuration = recEls.completionDuration().value.trim();
      let completionDurationMinutes = null;
      if (!recEls.completionTimingField().hidden && rawCompletionDuration) {
        const amount = Number(rawCompletionDuration);
        if (!Number.isSafeInteger(amount) || amount <= 0) {
          recEls.formMsg().textContent = 'Expected completion time must be a whole number greater than 0';
          recEls.formMsg().hidden = false;
          return;
        }
        const multiplier = recEls.completionUnit().value === 'hours' ? 60 : 1;
        completionDurationMinutes = amount * multiplier;
        if (!Number.isSafeInteger(completionDurationMinutes) || completionDurationMinutes > 2147483647) {
          recEls.formMsg().textContent = 'Expected completion time is too large';
          recEls.formMsg().hidden = false;
          return;
        }
      }

      const freqDays = [];
      if (recurringSelectedFreq === 'Weekly') {
        document.querySelectorAll('#weeklyDaysField input[type=checkbox]:checked').forEach(c => {
          freqDays.push(Number(c.value));
        });
        if (!freqDays.length) {
          recEls.formMsg().textContent = 'Please select at least one day'; recEls.formMsg().hidden = false; return;
        }
      }
      if (recurringSelectedFreq === 'Monthly') {
        const from = Number(recEls.monthlyFrom()?.value || recEls.monthlyDay()?.value || 0);
        const to = Number(recEls.monthlyTo()?.value || from);
        if (!Number.isFinite(from) || from < 1 || from > 31 || !Number.isFinite(to) || to < 1 || to > 31) {
          recEls.formMsg().textContent = 'Please select a valid duration (from/to days 1–31)';
          recEls.formMsg().hidden = false;
          return;
        }
        if (to < from) {
          recEls.formMsg().textContent = 'Duration "to" must be on or after "from"';
          recEls.formMsg().hidden = false;
          return;
        }
        // Send [from, to] — backend stores as "14-17" and fires daily in that window
        freqDays.push(from, to);
      }

      const body = {
        assigned_to: recEls.employee().value,
        department_id: recEls.department().value || null,
        project_id: recEls.project().value || null,
        task_type_id: recEls.taskType().value || null,
        description: recEls.description().value.trim(),
        priority: recEls.priority().value,
        frequency: recurringSelectedFreq,
        frequency_days: recurringSelectedFreq === 'Weekly' && recurringSelectedWeeklyInterval
          ? `days:${freqDays.join(',')};interval:${recurringSelectedWeeklyInterval}`
          : freqDays,
        completion_duration_minutes: completionDurationMinutes,
        start_date: recEls.startDate().value,
        end_date: recEls.endDate().value || null,
        checkpoints: getCheckpointValues()
      };

      recEls.saveBtn().disabled = true;
      try {
        if (editId) {
          await api(`/recurring-tasks/${editId}`, { method: 'PATCH', body });
          showToast('Recurring task updated ✅', 'success');
        } else {
          await api('/recurring-tasks', { method: 'POST', body });
          showToast('Recurring task created ✅', 'success');
        }
        closeRecurringModal();
        loadRecurringView();
      } catch (err) {
        recEls.formMsg().textContent = err.message;
        recEls.formMsg().hidden = false;
      } finally {
        recEls.saveBtn().disabled = false;
      }
    }


    // ─── PRE-DEFINED TASK LIST (task_bank) ───────────────────────────────────────
    // Everything is saved in advance except hours + target date, which are set
    // when the task is assigned. A row only becomes a real task (Delegated) at assign.
    let tbItems = [];
    let tbDelegateId = null;
    let tbLastType = '';
    let tbXlItems = [];
    const tbEl = (id) => document.getElementById(id);
    const TB_COLS = ['Project', 'Department', 'Task Type', 'Assign To', 'Priority', 'Rescheduling Possible', 'Description'];

    function tbFillEmployees(selId, deptId, keep, placeholder) {
      const sel = tbEl(selId);
      const dept = state.master.departments.find((d) => d.id === deptId);
      let list = state.master.employees;
      if (dept) {
        const m = list.filter((e) => normDeptName(e.department) === normDeptName(dept.name));
        if (m.length) list = m;
      }
      fillSelect(sel, list, { placeholder, labelKey: 'full_name' });
      if (keep && list.some((e) => e.id === keep)) sel.value = keep;
    }

    async function loadTaskBank() {
      await loadMasterData();
      fillSelect(tbEl('tb-department'), state.master.departments, { placeholder: 'Select department' });
      fillSelect(tbEl('tb-project'), state.master.taskProjects, { placeholder: 'Select project' });
      fillSelect(tbEl('tb-tasktype'), state.master.taskTypes, { placeholder: 'Select task type' });
      tbFillEmployees('tb-employee', '', '', 'Assign later');
      await refreshTaskBank();
    }

    async function refreshTaskBank() {
      const box = tbEl('tbList');
      if (!box) return;
      box.innerHTML = '<tr><td colspan="6" class="empty-state">Loading…</td></tr>';
      try {
        tbItems = await api('/task-bank');
        renderTaskBank();
      } catch (err) { showToast(err.message, 'error'); }
    }

    function renderTaskBank() {
      const box = tbEl('tbList');
      if (!tbItems.length) {
        box.innerHTML = '<tr><td colspan="6" class="empty-state">The list is empty. Add a task from the side panel or upload an Excel file.</td></tr>';
        return;
      }
      const nameOf = (list, id, key = 'name') => list.find((x) => x.id === id)?.[key] || '';
      box.innerHTML = tbItems.map((t) => {
        const dept = nameOf(state.master.departments, t.department_id);
        const type = nameOf(state.master.taskTypes, t.task_type_id);
        const emp = nameOf(state.master.employees, t.assigned_to, 'full_name');
        const used = t.times_delegated
          ? `Assigned ${t.times_delegated}× · last ${escapeHtml(fmtDateOnly(t.last_delegated_at))}`
          : 'Not assigned yet';
        return `
        <tr>
          <td>${escapeHtml(t.project?.name || '—')}</td>
          <td>${escapeHtml(dept || '—')}${type ? `<div style="font-size:.74rem;color:#64748B">${escapeHtml(type)}</div>` : ''}</td>
          <td>${escapeHtml(emp || '—')}</td>
          <td>${escapeHtml(t.priority || 'Medium')}</td>
          <td style="white-space:pre-wrap">${escapeHtml(t.details || '—')}<div style="font-size:.72rem;color:#64748B;margin-top:3px">${used}</div></td>
          <td>
            <button class="action-btn action-accept" style="display:block;width:100%;margin-bottom:6px" data-tb-delegate="${t.id}">➡️ Assign</button>
            <button class="action-btn action-reject" style="display:block;width:100%" data-tb-delete="${t.id}">🗑️ Delete</button>
          </td>
        </tr>`;
      }).join('');
    }

    // ----- assign popup: only hours + target date are new here -----
    function openTbDelegate(id) {
      const t = tbItems.find((x) => x.id === id);
      if (!t) return;
      tbDelegateId = id;
      tbEl('tbdTitle').textContent = t.details || '';
      fillSelect(tbEl('tbd-department'), state.master.departments, { placeholder: 'Select department' });
      fillSelect(tbEl('tbd-project'), state.master.taskProjects, { placeholder: 'Select project' });
      fillSelect(tbEl('tbd-tasktype'), state.master.taskTypes, { placeholder: 'Select task type' });
      tbFillEmployees('tbd-employee', '', t.assigned_to, 'Select employee');
      tbEl('tbd-department').value = t.department_id || '';
      tbEl('tbd-project').value = t.project_id || '';
      tbEl('tbd-tasktype').value = t.task_type_id || tbLastType;
      tbEl('tbd-hours').value = '';
      tbEl('tbd-priority').value = t.priority || 'Medium';
      tbEl('tbd-reschedule').value = t.rescheduling_possible ? 'true' : 'false';
      tbEl('tbd-date').value = '';
      tbEl('tbd-attachment').value = '';
      tbEl('tbd-voicenote').value = '';
      tbEl('tbd-remove').checked = false;
      hideFormMsg(tbEl('tbdMsg'));
      tbEl('tbDelegateModal').hidden = false;
    }

    function closeTbDelegate() {
      tbEl('tbDelegateModal').hidden = true;
      tbDelegateId = null;
    }

    async function confirmTbDelegate() {
      const msg = tbEl('tbdMsg');
      hideFormMsg(msg);
      const t = tbItems.find((x) => x.id === tbDelegateId);
      if (!t) return;
      const employee = tbEl('tbd-employee').value;
      const department = tbEl('tbd-department').value;
      const taskType = tbEl('tbd-tasktype').value;
      const hours = tbEl('tbd-hours').value;
      const date = tbEl('tbd-date').value;
      if (!employee || !department || !taskType || !hours || !date) {
        showFormMsg(msg, 'Assign to, department, task type, hours and target date are required');
        return;
      }
      const btn = tbEl('tbdConfirm');
      btn.disabled = true;
      try {
        const fd = new FormData();
        fd.append('department_id', department);
        fd.append('assigned_to', employee);
        fd.append('project_id', tbEl('tbd-project').value);
        fd.append('task_type_id', taskType);
        fd.append('description', t.details || '');
        fd.append('hours_to_complete', hours);
        fd.append('target_date', date);
        fd.append('priority', tbEl('tbd-priority').value);
        fd.append('rescheduling_possible', tbEl('tbd-reschedule').value);
        const attachment = tbEl('tbd-attachment').files[0];
        const voiceNote = tbEl('tbd-voicenote').files[0];
        if (attachment) fd.append('attachment', attachment);
        if (voiceNote) fd.append('voice_note', voiceNote);
        await api('/tasks', { method: 'POST', body: fd, isForm: true });
        tbLastType = taskType;
        if (tbEl('tbd-remove').checked) await api(`/task-bank/${t.id}`, { method: 'DELETE' });
        else await api(`/task-bank/${t.id}/delegated`, { method: 'PATCH' });
        showToast('Task assigned ✅', 'success');
        closeTbDelegate();
        await refreshTaskBank();
      } catch (err) {
        showFormMsg(msg, err.message);
      } finally {
        btn.disabled = false;
      }
    }

    // ----- Excel: format download + upload -----
    async function tbDownloadFormat() {
      const XLSX = await import('xlsx');
      const m = state.master;
      const wb = XLSX.utils.book_new();
      const tasks = XLSX.utils.aoa_to_sheet([
        TB_COLS,
        ['Project name', 'Department name', 'Task type', 'Employee name (optional)', 'Medium', 'No', 'Example: Weekly site visit report details (delete this example row)'],
      ]);
      tasks['!cols'] = TB_COLS.map(() => ({ wch: 26 }));
      XLSX.utils.book_append_sheet(wb, tasks, 'Tasks');
      const pri = ['Low', 'Medium', 'High'];
      const yn = ['Yes', 'No'];
      const n = Math.max(m.taskProjects.length, m.departments.length, m.taskTypes.length, m.employees.length, 3);
      const rows = [['Projects', 'Departments', 'Task Types', 'Employees', 'Priority', 'Rescheduling']];
      for (let i = 0; i < n; i += 1) {
        rows.push([m.taskProjects[i]?.name || '', m.departments[i]?.name || '', m.taskTypes[i]?.name || '', m.employees[i]?.full_name || '', pri[i] || '', yn[i] || '']);
      }
      const ref = XLSX.utils.aoa_to_sheet(rows);
      ref['!cols'] = rows[0].map(() => ({ wch: 26 }));
      XLSX.utils.book_append_sheet(wb, ref, 'Valid values');
      XLSX.writeFile(wb, 'predefined-task-list-format.xlsx');
    }

    async function tbParseExcel(file) {
      const XLSX = await import('xlsx');
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
      const norm = (v) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const find = (list, v, key = 'name') => {
        const t = norm(v);
        return t ? list.find((x) => norm(x[key]) === t) : null;
      };
      const get = (r, col) => {
        const hit = Object.keys(r).find((c) => norm(c).replace(/\*/g, '').trim() === norm(col));
        return hit ? String(r[hit]).trim() : '';
      };
      const m = state.master;
      const items = [];
      const warns = [];
      rows.forEach((r, i) => {
        const details = get(r, 'Description');
        if (!details || /^example:/i.test(details)) return;
        const line = i + 2;
        const lookup = (col, list, key) => {
          const v = get(r, col);
          if (!v) return '';
          const hit = find(list, v, key);
          if (!hit) warns.push(`Row ${line}: ${col} "${v}" was not found in the system (left blank)`);
          return hit ? hit.id : '';
        };
        const pr = norm(get(r, 'Priority'));
        items.push({
          details,
          project_id: lookup('Project', m.taskProjects),
          department_id: lookup('Department', m.departments),
          task_type_id: lookup('Task Type', m.taskTypes),
          assigned_to: lookup('Assign To', m.employees, 'full_name'),
          priority: pr === 'high' ? 'High' : pr === 'low' ? 'Low' : 'Medium',
          rescheduling_possible: /^y/i.test(get(r, 'Rescheduling Possible')),
        });
      });
      return { items, warns };
    }

    function tbShowTab(which) {
      const add = which === 'add';
      tbEl('tbForm').hidden = !add;
      tbEl('tbXlPane').hidden = add;
      tbEl('tbTabAdd').classList.toggle('active', add);
      tbEl('tbTabXl').classList.toggle('active', !add);
    }

    // Handlers assigned with on* (not addEventListener) so a remount can never double-bind
    // them — a double-bound Assign/Import button would create duplicates.
    if (tbEl('tbForm')) {
      tbEl('tbTabAdd').onclick = () => tbShowTab('add');
      tbEl('tbTabXl').onclick = () => tbShowTab('xl');
      tbEl('tb-department').onchange = () => {
        tbFillEmployees('tb-employee', tbEl('tb-department').value, tbEl('tb-employee').value, 'Assign later');
      };
      tbEl('tbForm').onsubmit = async (e) => {
        e.preventDefault();
        const msg = tbEl('tbMsg');
        hideFormMsg(msg);
        try {
          await api('/task-bank', {
            method: 'POST',
            body: {
              details: tbEl('tb-details').value,
              department_id: tbEl('tb-department').value || null,
              assigned_to: tbEl('tb-employee').value || null,
              project_id: tbEl('tb-project').value || null,
              task_type_id: tbEl('tb-tasktype').value || null,
              priority: tbEl('tb-priority').value,
              rescheduling_possible: tbEl('tb-reschedule').value,
            },
          });
          // bulk entry: keep the common fields, clear only the per-task one
          tbEl('tb-details').value = '';
          tbEl('tb-details').focus();
          showToast('Saved to list ✅', 'success');
          await refreshTaskBank();
        } catch (err) { showFormMsg(msg, err.message); }
      };
      tbEl('tbList').onclick = async (e) => {
        const d = e.target.closest('[data-tb-delegate]');
        if (d) return openTbDelegate(d.dataset.tbDelegate);
        const x = e.target.closest('[data-tb-delete]');
        if (x) {
          if (!confirm('Delete this task from the list?')) return;
          try {
            await api(`/task-bank/${x.dataset.tbDelete}`, { method: 'DELETE' });
            await refreshTaskBank();
          } catch (err) { showToast(err.message, 'error'); }
        }
      };
      tbEl('tbd-employee').onchange = () => {
        const emp = state.master.employees.find((u) => u.id === tbEl('tbd-employee').value);
        const dept = state.master.departments.find((d) => normDeptName(d.name) === normDeptName(emp?.department));
        if (dept) tbEl('tbd-department').value = dept.id;
      };
      tbEl('tbdConfirm').onclick = confirmTbDelegate;
      tbEl('tbdCancel').onclick = closeTbDelegate;
      tbEl('tbdClose').onclick = closeTbDelegate;

      tbEl('tbXlFormat').onclick = () => tbDownloadFormat().catch((err) => showToast(err.message, 'error'));
      tbEl('tbXlFile').onchange = async () => {
        const file = tbEl('tbXlFile').files[0];
        const msg = tbEl('tbXlMsg');
        tbXlItems = [];
        tbEl('tbXlImport').hidden = true;
        if (!file) { msg.textContent = ''; return; }
        try {
          const { items, warns } = await tbParseExcel(file);
          tbXlItems = items;
          msg.textContent = items.length
            ? `${items.length} task(s) ready to import.${warns.length ? `\n\n⚠️ ${warns.length} warning(s):\n${warns.slice(0, 8).join('\n')}${warns.length > 8 ? '\n…' : ''}` : ''}`
            : 'No tasks found in this file. Please use the downloaded format.';
          tbEl('tbXlImport').hidden = !items.length;
          tbEl('tbXlImport').textContent = `Import ${items.length} task(s)`;
        } catch (err) { msg.textContent = `Could not read the file: ${err.message}`; }
      };
      tbEl('tbXlImport').onclick = async () => {
        if (!tbXlItems.length) return;
        const btn = tbEl('tbXlImport');
        btn.disabled = true;
        try {
          const r = await api('/task-bank/bulk', { method: 'POST', body: { items: tbXlItems } });
          showToast(`${r.imported} tasks added to the list ✅`, 'success');
          tbXlItems = [];
          tbEl('tbXlFile').value = '';
          tbEl('tbXlMsg').textContent = '';
          btn.hidden = true;
          tbShowTab('add');
          await refreshTaskBank();
        } catch (err) { showToast(err.message, 'error'); }
        finally { btn.disabled = false; }
      };
    }

    async function loadRecurringView() {
      const isAdmin = state.user.role === 'admin';
      // NOTE: this used to also check state.user.can_add_employee, which is an
      // "Add employee" permission unrelated to recurring tasks. That caused any
      // employee granted that one permission to also get the admin recurring
      // task view (Add Recurring Task button, edit/delete, etc.), even though
      // the backend only allows actual admins to create/edit/delete recurring
      // tasks (see requireAdmin in recurring_tasks.js). Gate on isAdmin only.
      const canManageRecurring = isAdmin;
      recEls.openBtn().hidden = !canManageRecurring;
      recEls.adminWrap().hidden = !canManageRecurring;
      recEls.empWrap().hidden = canManageRecurring;

      if (canManageRecurring) {
        await loadAdminRecurringTasks();
      } else {
        await loadEmployeeRecurringTasks();
      }
    }
    // ─── Admin view ───────────────────────────────────────────────────────────────

    async function loadAdminRecurringTasks() {
      const tbody = recEls.adminTable();
      tbody.innerHTML = `<tr><td colspan="9" class="empty-state">Loading…</td></tr>`;
      recEls.adminCards().innerHTML = `<div class="empty-state">Loading…</div>`;
      try {
        const tasks = await api('/recurring-tasks/all');
        adminRecurringRows = Array.isArray(tasks) ? tasks : [];
        const availableIds = new Set(adminRecurringRows.map((task) => String(task.id)));
        selectedAdminRecurringTaskIds.forEach((id) => {
          if (!availableIds.has(id)) selectedAdminRecurringTaskIds.delete(id);
        });
        renderCurrentRecurringView();
      } catch (err) { showToast(err.message, 'error'); }
    }

    function freqLabel(task) {
      if (task.frequency === 'Weekly' && task.frequency_days) {
        const configured = task.frequency_days.match(/^days:([0-6](?:,[0-6])*)[;]interval:(\d+)$/);
        if (configured) {
          const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
          const days = configured[1].split(',').map(Number).map(d => dayNames[d]).join(', ');
          return `Weekly (${days}; every ${configured[2]} days)`;
        }
        const interval = task.frequency_days.match(/^every:(\d+)$/);
        if (interval) return `Weekly (every ${interval[1]} days)`;
        const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const days = task.frequency_days.split(',').map(Number).map(d => dayNames[d]).join(', ');
        return `Weekly (${days})`;
      }
      if (task.frequency === 'Monthly') {
        const fallback = Number(String(task.start_date || '').slice(8, 10)) || 1;
        const { from, to } = parseMonthlyDuration(task.frequency_days, fallback);
        const suf = (n) =>
          n === 1 || n === 21 || n === 31 ? 'st'
            : n === 2 || n === 22 ? 'nd'
              : n === 3 || n === 23 ? 'rd'
                : 'th';
        if (from === to) return `Monthly (${from}${suf(from)})`;
        return `Monthly (${from}${suf(from)}–${to}${suf(to)})`;
      }
      if (task.frequency === 'After every N months' && task.frequency_days) {
        return `After every ${task.frequency_days} month${task.frequency_days === '1' ? '' : 's'}`;
      }
      return task.frequency;
    }

    function renderAdminRecurringTable(tasks) {
      const tbody = recEls.adminTable();
      if (!tasks.length) {
        tbody.innerHTML = `<tr><td colspan="9" class="empty-state">No recurring tasks yet</td></tr>`;
        return;
      }
      tbody.innerHTML = '';
      tasks.forEach(task => {
        const tr = document.createElement('tr');
        const cpCount = (task.checkpoints || []).length;
        tr.innerHTML = `
          <td><input type="checkbox" class="admin-recurring-task-select" value="${escapeHtml(task.id)}" aria-label="Select recurring task"></td>
          <td><strong>${escapeHtml(task.assigned_to_user?.full_name ?? '—')}</strong></td>
          <td style="max-width:200px">${escapeHtml(task.project?.name ?? '—')}</td>
          <td style="max-width:200px">${escapeHtml(task.description?.slice(0, 80) ?? '—')}${task.description?.length > 80 ? '…' : ''}</td>
          <td>${escapeHtml(freqLabel(task))}</td>
          <td style="font-size:12px">${escapeHtml(task.start_date ?? '—')} → ${escapeHtml(task.end_date ?? 'ongoing')}</td>
          <td>${cpCount ? `${cpCount} checkpoint${cpCount > 1 ? 's' : ''}` : '<span style="color:#aaa">None</span>'}</td>
          <td><span class="pill ${task.is_active ? 'pill-In-Progress' : 'pill-Rejected'}">${task.is_active ? 'Active' : 'Inactive'}</span></td>
          <td class="row-actions"></td>
        `;
        const actCell = tr.lastElementChild;
        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'action-btn action-accept rec-icon-action';
        editBtn.dataset.label = 'Edit';
        editBtn.setAttribute('aria-label', 'Edit');
        editBtn.title = 'Edit';
        editBtn.innerHTML = tfIcon('pencil');
        editBtn.addEventListener('click', () => openRecurringModal(task));
        const toggleLabel = task.is_active ? 'Stop' : 'Continue';
        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = `action-btn ${task.is_active ? 'action-updation' : 'action-complete'} rec-icon-action`;
        toggleBtn.dataset.label = toggleLabel;
        toggleBtn.setAttribute('aria-label', toggleLabel);
        toggleBtn.title = toggleLabel;
        toggleBtn.innerHTML = tfIcon(task.is_active ? 'pause' : 'play');
        toggleBtn.addEventListener('click', () => toggleRecurringStopContinue(task));
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'action-btn action-reject rec-icon-action';
        delBtn.dataset.label = 'Delete';
        delBtn.setAttribute('aria-label', 'Delete');
        delBtn.title = 'Delete';
        delBtn.innerHTML = tfIcon('trash');
        delBtn.addEventListener('click', () => deleteRecurringTask(task));
        actCell.appendChild(editBtn); actCell.appendChild(toggleBtn); actCell.appendChild(delBtn);
        tbody.appendChild(tr);
      });
    }

    function renderAdminRecurringCards(tasks) {
      const wrap = recEls.adminCards();
      if (!tasks.length) { wrap.innerHTML = `<div class="empty-state">No recurring tasks yet</div>`; return; }
      wrap.innerHTML = '';
      tasks.forEach(task => {
        const cpCount = (task.checkpoints || []).length;
        const card = document.createElement('div');
        card.className = 'task-card';
        card.innerHTML = `
          <div class="task-card-header">
            <label class="recurring-card-select">
              <input type="checkbox" class="admin-recurring-task-select" value="${escapeHtml(task.id)}" aria-label="Select recurring task">
              Select
            </label>
            <span class="pill ${task.is_active ? 'pill-In-Progress' : 'pill-Rejected'}">${task.is_active ? 'Active' : 'Inactive'}</span>
            <span style="font-size:12px;color:#888">${escapeHtml(freqLabel(task))}</span>
          </div>
          <div class="task-card-body">
            <div class="task-detail-line"><span class="task-detail-label">Employee:</span> ${escapeHtml(task.assigned_to_user?.full_name ?? '—')}</div>
            <div class="task-detail-line"><span class="task-detail-label">Task:</span> ${escapeHtml(task.description?.slice(0, 100) ?? '—')}${task.description?.length > 100 ? '…' : ''}</div>
            <div class="task-detail-line"><span class="task-detail-label">Period:</span> ${escapeHtml(task.start_date)} → ${escapeHtml(task.end_date ?? 'ongoing')}</div>
            <div class="task-detail-line"><span class="task-detail-label">Checkpoints:</span> ${cpCount ? `${cpCount}` : 'None'}</div>
          </div>
          <div class="task-card-actions">
            <button type="button" class="action-btn action-accept rec-icon-action edit-rec-btn" data-label="Edit" aria-label="Edit" title="Edit">${tfIcon('pencil')}</button>
            <button type="button" class="action-btn ${task.is_active ? 'action-updation' : 'action-complete'} rec-icon-action toggle-rec-btn" data-label="${task.is_active ? 'Stop' : 'Continue'}" aria-label="${task.is_active ? 'Stop' : 'Continue'}" title="${task.is_active ? 'Stop' : 'Continue'}">${tfIcon(task.is_active ? 'pause' : 'play')}</button>
            <button type="button" class="action-btn action-reject rec-icon-action del-rec-btn" data-label="Delete" aria-label="Delete" title="Delete">${tfIcon('trash')}</button>
          </div>
        `;
        card.querySelector('.edit-rec-btn').addEventListener('click', () => openRecurringModal(task));
        card.querySelector('.toggle-rec-btn').addEventListener('click', () => toggleRecurringStopContinue(task));
        card.querySelector('.del-rec-btn').addEventListener('click', () => deleteRecurringTask(task));
        wrap.appendChild(card);
      });
    }

    async function toggleRecurringStopContinue(task) {
      const action = task.is_active ? 'stop' : 'continue';
      try {
        await api(`/recurring-tasks/${task.id}/${action}`, { method: 'POST' });
        showToast(
          task.is_active
            ? 'Recurring task stopped'
            : 'Recurring task will continue from tomorrow',
          'success'
        );
        loadRecurringView();
      } catch (err) { showToast(err.message, 'error'); }
    }

    async function deleteRecurringTask(task) {
      if (!confirm(`Delete recurring task "${task.description?.slice(0, 60)}"? This cannot be undone.`)) return;
      try {
        await api(`/recurring-tasks/${task.id}`, { method: 'DELETE' });
        showToast('Recurring task deleted', 'success');
        loadRecurringView();
      } catch (err) { showToast(err.message, 'error'); }
    }

    async function deleteSelectedRecurringTasks() {
      const ids = [...selectedAdminRecurringTaskIds];
      if (!ids.length) return;
      if (!confirm(`Delete ${ids.length} selected recurring task${ids.length === 1 ? '' : 's'}? This cannot be undone.`)) {
        return;
      }

      const button = document.getElementById('deleteSelectedRecurringTasks');
      if (button) button.disabled = true;
      try {
        const result = await api('/recurring-tasks/bulk-delete', {
          method: 'POST',
          body: { ids },
        });
        selectedAdminRecurringTaskIds.clear();
        const deletedCount = Array.isArray(result.deleted_ids) ? result.deleted_ids.length : 0;
        showToast(`Deleted ${deletedCount} recurring task${deletedCount === 1 ? '' : 's'}.`, 'success');
        await loadRecurringView();
      } catch (err) {
        showToast(err.message || 'Could not delete the selected recurring tasks.', 'error');
        await loadRecurringView();
      } finally {
        syncRecurringSelectionControls();
      }
    }

    recEls.adminWrap().addEventListener('change', (event) => {
      const target = event.target;
      if (target.id === 'selectVisibleRecurringTasks') {
        visibleAdminRecurringTaskIds.forEach((id) => {
          if (target.checked) selectedAdminRecurringTaskIds.add(id);
          else selectedAdminRecurringTaskIds.delete(id);
        });
      } else if (target.matches('.admin-recurring-task-select')) {
        if (target.checked) selectedAdminRecurringTaskIds.add(target.value);
        else selectedAdminRecurringTaskIds.delete(target.value);
      }
      syncRecurringSelectionControls();
    });
    document.getElementById('deleteSelectedRecurringTasks')
      ?.addEventListener('click', deleteSelectedRecurringTasks);

    // ─── Employee view ────────────────────────────────────────────────────────────

    // async function loadEmployeeRecurringTasks() {
    //   const wrap = recEls.empList();
    //   wrap.innerHTML = `<div class="empty-state">Loading your recurring tasks…</div>`;
    //   try {
    //     const tasks = await api('/recurring-tasks/my');
    //     renderEmployeeRecurringList(tasks);
    //   } catch (err) { showToast(err.message, 'error'); }
    // }

    async function loadEmployeeRecurringTasks() {
      const wrap = recEls.empList();
      const tbody = document.getElementById('employeeRecurringTableBody');
      wrap.innerHTML = `<div class="empty-state">Loading your recurring tasks…</div>`;
      if (tbody) tbody.innerHTML = `<tr><td colspan="4" class="empty-state">Loading…</td></tr>`;
      try {
        const tasks = await api('/recurring-tasks/my');
        employeeRecurringRows = Array.isArray(tasks) ? tasks : [];
        renderCurrentRecurringView();
      } catch (err) { showToast(err.message, 'error'); }
    }

    // Default refresh used after marking a recurring task done from the main
    // "My recurring tasks" page. (The admin's own recurring tasks inside "My
    // Tasks" are merged into that table directly and refresh via loadMyTasks.)
    async function refreshMainRecurringView() {
      const refreshed = await api('/recurring-tasks/my');
      employeeRecurringRows = Array.isArray(refreshed) ? refreshed : [];
      renderCurrentRecurringView();
    }

    // Desktop table view — same data as the card list above, laid out as rows.
    // tbody/refreshFn are overridable so this same renderer can also be reused
    // for an admin's own recurring tasks inside the "My Tasks" tab.
    function renderEmployeeRecurringTable(allTasks, tbody = document.getElementById('employeeRecurringTableBody'), refreshFn = refreshMainRecurringView) {
      if (!tbody) return;
      // Backend already sends exactly the rows that belong here: one per
      // pending due date (including any missed/backdated days, each keeping
      // its own row), plus today's if it just got marked done. Nothing to
      // filter here — a missed day like the 6th shows alongside the 7th
      // instead of disappearing once the 7th's instance is created.
      const tasks = allTasks;
      if (!tasks.length) {
        tbody.innerHTML = `<tr><td colspan="4" class="empty-state">No recurring tasks assigned to you</td></tr>`;
        return;
      }
      tbody.innerHTML = '';
      tasks.forEach((task) => {
        const tr = document.createElement('tr');
        const inst = task.instance;
        const checkpoints = (task.checkpoints || []).sort((a, b) => a.sort_order - b.sort_order);
        const completedIds = inst
          ? (inst.recurring_task_checkpoint_completions || []).map((c) => c.checkpoint_id)
          : [];
        const allDone = checkpoints.length > 0 && completedIds.length === checkpoints.length;
        const isCompleted = inst?.status === 'Completed' || inst?.status === 'NotApplicable';
        const isNa = inst?.status === 'NotApplicable';
        const completedOverdue = inst?.status === 'Completed' && isRecurringCompletionOverdue(task);
        const activeTimer = recurringTimerInfo(task);
        const isOverdue = isRecurringTaskOverdue(task) && !isCompleted;
        const canAct = !isCompleted;
        const statusText = isNa ? 'Not Applicable'
          : isCompleted ? (completedOverdue ? 'Completed (Overdue)' : 'Completed')
            : activeTimer ? (activeTimer.overdue ? 'Overdue' : 'In Progress')
              : checkpoints.length === 0 ? (isOverdue ? 'Pending (overdue)' : 'Pending')
                : `Pending (${completedIds.length}/${checkpoints.length} done)${isOverdue ? ' — overdue' : ''}`;
        const pillClass = isNa ? 'pill-InProgress'
          : isCompleted ? (completedOverdue ? 'pill-Rejected' : 'pill-Completed')
            : activeTimer ? (activeTimer.overdue ? 'pill-Rejected' : 'pill-InProgress')
              : isOverdue ? 'pill-Rejected'
                : 'pill-InProgress';

        const tdTask = document.createElement('td');
        tdTask.innerHTML = `
          <div class="task-detail-line"><strong>${escapeHtml(task.description ?? '')}</strong></div>
          ${task.project ? `<div class="task-detail-line"><span class="task-detail-label">Project:</span> ${escapeHtml(task.project.name)}</div>` : ''}
          ${task.task_type ? `<div class="task-detail-line"><span class="task-detail-label">Type:</span> ${escapeHtml(task.task_type.name)}</div>` : ''}
        `;

        const tdFreq = document.createElement('td');
        tdFreq.textContent = freqLabel(task);

        // Each row is its own due date now — the 6th's missed instance shows
        // "6 Jul" here while the 7th's shows "7 Jul", side by side as separate rows.
        const tdDate = document.createElement('td');
        tdDate.style.whiteSpace = 'nowrap';
        tdDate.textContent = fmtDateOnly(task.due_date);

        const tdStatus = document.createElement('td');
        tdStatus.innerHTML = `<span class="pill ${pillClass}"${activeTimer ? ` data-recurring-status-due="${escapeHtml(activeTimer.dueAt)}"` : ''}>${escapeHtml(statusText)}</span>${recurringTimerMarkup(task)}`;
        if (canAct) {
          const actions = document.createElement('div');
          actions.style.marginTop = '6px';
          actions.style.display = 'flex';
          actions.style.gap = '6px';
          actions.style.flexWrap = 'wrap';
          appendRecurringActionButtons(actions, task, inst, checkpoints, refreshFn);
          tdStatus.appendChild(actions);
        }

        tr.append(tdTask, tdFreq, tdDate, tdStatus);
        tbody.appendChild(tr);
      });
    }

    // Shared recurring actions for employee table, cards, and My Tasks.
    function appendRecurringActionButtons(container, task, inst, checkpoints, refreshFn) {
      if (isDeliverableRecurringTask(task) && !inst?.started_at) {
        const startBtn = document.createElement('button');
        startBtn.className = 'action-btn action-start';
        startBtn.textContent = '▶ Start Task';
        startBtn.addEventListener('click', async () => {
          startBtn.disabled = true;
          try {
            const durationMinutes = await askDeliverableWorkDuration();
            if (durationMinutes == null) return;
            await api(`/recurring-tasks/instances/${inst.id}/start`, {
              method: 'POST',
              body: { duration_minutes: durationMinutes },
            });
            await refreshFn();
            const duration = `${Math.floor(durationMinutes / 60)}h ${durationMinutes % 60}m`;
            showToast(`Task started · ${duration} to complete`, 'success');
            refreshNavBadges();
          } catch (err) {
            showToast(err.message || 'Could not start deliverable task', 'error');
          } finally {
            if (startBtn.isConnected) startBtn.disabled = false;
          }
        });
        container.appendChild(startBtn);
      } else {
        const doneBtn = document.createElement('button');
        doneBtn.className = 'action-btn action-accept';
        doneBtn.textContent = '✅ Done';
        doneBtn.addEventListener('click', () => openRecurringDoneFlow(task, inst, checkpoints, refreshFn));
        container.appendChild(doneBtn);
      }

      const naBtn = document.createElement('button');
      naBtn.className = 'action-btn action-reject';
      naBtn.textContent = '⊘ Not Applicable';
      naBtn.title = 'Not applicable for this occurrence only — the next scheduled period will still appear';
      naBtn.addEventListener('click', () => markRecurringNotApplicable(inst, refreshFn));
      container.appendChild(naBtn);
    }

    async function markRecurringNotApplicable(inst, refresh = refreshMainRecurringView) {
      if (!inst) return;
      if (!confirm('Mark Not Applicable for this occurrence only?\n\nThe next scheduled period will still appear.')) return;
      try {
        await api(`/recurring-tasks/instances/${inst.id}/not-applicable`, { method: 'POST' });
        await refresh();
        showToast('Marked Not Applicable for this occurrence ⊘', 'success');
        refreshNavBadges();
      } catch (err) {
        showToast(err.message, 'error');
      }
    }

    // Shared "Done" flow for a recurring task instance, used by both the table
    // and card views. Always opens a modal: tick checkpoints (if any) + optional
    // photo, then Submit. Photo is never required.
    async function openRecurringDoneFlow(task, inst, checkpoints, refresh = refreshMainRecurringView) {
      if (!inst) return;

      const completedIds = (inst.recurring_task_checkpoint_completions || []).map(c => c.checkpoint_id);
      const modal = document.getElementById('checkpointModal');
      const titleEl = document.getElementById('checkpointModalTitle');
      const listEl = document.getElementById('checkpointModalList');
      const msgEl = document.getElementById('checkpointModalMsg');
      const submitBtn = document.getElementById('submitCheckpointModal');
      const photoInput = document.getElementById('checkpointModalPhoto');

      titleEl.textContent = task.description || 'Mark done';
      msgEl.hidden = true;
      if (photoInput) photoInput.value = '';

      if (checkpoints.length === 0) {
        listEl.innerHTML = `<p class="form-note">Mark this due date as done. You can attach a photo if you want.</p>`;
      } else {
        listEl.innerHTML = `<div class="checkpoint-list">` + checkpoints.map(cp => {
          const done = completedIds.includes(cp.id);
          return `
            <label class="checkpoint-item ${done ? 'cp-done' : ''}" data-cp="${cp.id}">
              <input type="checkbox" class="cp-checkbox" ${done ? 'checked' : ''} />
              <span>${escapeHtml(cp.label)}</span>
            </label>`;
        }).join('') + `</div>
          <p class="form-note" style="margin-top:8px">Tick every checkpoint, then submit. Photo is optional.</p>`;

        listEl.querySelectorAll('.cp-checkbox').forEach(cb => {
          cb.addEventListener('change', (e) => {
            e.target.closest('label').classList.toggle('cp-done', cb.checked);
          });
        });
      }

      submitBtn.disabled = false;
      submitBtn.textContent = checkpoints.length ? 'Submit' : 'Mark done';

      function close() {
        modal.hidden = true;
        submitBtn.removeEventListener('click', onSubmit);
        document.getElementById('cancelCheckpointModal')?.removeEventListener('click', close);
        document.getElementById('closeCheckpointModal')?.removeEventListener('click', close);
      }

      async function onSubmit() {
        msgEl.hidden = true;
        const checkedIds = checkpoints.length
          ? [...listEl.querySelectorAll('.cp-checkbox:checked')].map(cb => cb.closest('label').dataset.cp)
          : [];

        if (checkpoints.length && checkedIds.length !== checkpoints.length) {
          msgEl.textContent = 'Tick every checkpoint to mark this done.';
          msgEl.hidden = false;
          return;
        }

        const photoFile = photoInput?.files?.[0] || null;
        const formData = new FormData();
        if (photoFile) formData.append('photo', photoFile);

        submitBtn.disabled = true;
        try {
          let updated;
          if (checkpoints.length === 0) {
            updated = await api(`/recurring-tasks/instances/${inst.id}/complete`, {
              method: 'POST',
              body: formData,
              isForm: true,
            });
          } else {
            formData.append('checkpoint_ids', JSON.stringify(checkedIds));
            updated = await api(`/recurring-tasks/instances/${inst.id}/submit`, {
              method: 'POST',
              body: formData,
              isForm: true,
            });
          }
          close();
          await refresh();
          if (updated.status === 'Completed') {
           
            showToast(
              photoFile ? 'Done — photo saved ✅' : 'Task marked as done ✅',
              'success'
            );
          } else {
            showToast('Checkpoints saved', 'success');
          }
          refreshNavBadges();
        } catch (err) {
          msgEl.textContent = err.message;
          msgEl.hidden = false;
          submitBtn.disabled = false;
        }
      }

      submitBtn.addEventListener('click', onSubmit);
      document.getElementById('cancelCheckpointModal')?.addEventListener('click', close);
      document.getElementById('closeCheckpointModal')?.addEventListener('click', close);
      modal.hidden = false;
    }

    function renderEmployeeRecurringList(tasks, wrap = recEls.empList(), refreshFn = refreshMainRecurringView) {
      if (!tasks.length) {
        wrap.innerHTML = `<div class="empty-state">No recurring tasks assigned to you</div>`;
        return;
      }
      wrap.innerHTML = '';

      // Backend sends one row per pending due date, oldest first. Keep future
      // completion-window tasks separate from overdue tasks.
      const todays = tasks.filter(t => t.is_today || t.is_completed_today);
      const overdue = tasks.filter(t =>
        !['Completed', 'NotApplicable'].includes(t.instance?.status) && isRecurringTaskOverdue(t)
      );
      const openTasks = tasks.filter(t =>
        !t.is_today &&
        !['Completed', 'NotApplicable'].includes(t.instance?.status) &&
        !isRecurringTaskOverdue(t)
      );

      if (overdue.length) {
        const hdr = document.createElement('div');
        hdr.className = 'nav-section-label'; hdr.textContent = 'Overdue';
        wrap.appendChild(hdr);
        overdue.forEach(t => wrap.appendChild(buildEmployeeRecurringCard(t, refreshFn)));
      }

      if (openTasks.length) {
        const hdr = document.createElement('div');
        hdr.className = 'nav-section-label'; hdr.textContent = 'Open tasks';
        wrap.appendChild(hdr);
        openTasks.forEach(t => wrap.appendChild(buildEmployeeRecurringCard(t, refreshFn)));
      }

      const hdr = document.createElement('div');
      hdr.className = 'nav-section-label'; hdr.style.marginTop = overdue.length || openTasks.length ? '24px' : '0';
      hdr.textContent = "Today's tasks";
      wrap.appendChild(hdr);
      if (todays.length) {
        todays.forEach(t => wrap.appendChild(buildEmployeeRecurringCard(t, refreshFn)));
      } else {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.innerHTML = `${tfIcon('done')} Nothing due today`;
        wrap.appendChild(empty);
      }
    }

    function buildEmployeeRecurringCard(task, refreshFn = refreshMainRecurringView) {
      const card = document.createElement('div');
      card.className = 'task-card';
      const inst = task.instance;
      const checkpoints = (task.checkpoints || []).sort((a, b) => a.sort_order - b.sort_order);
      const completedIds = inst
        ? (inst.recurring_task_checkpoint_completions || []).map(c => c.checkpoint_id)
        : [];
      const allDone = checkpoints.length > 0 && completedIds.length === checkpoints.length;
      const isCompleted = inst?.status === 'Completed' || inst?.status === 'NotApplicable';
      const isNa = inst?.status === 'NotApplicable';
      const completedOverdue = inst?.status === 'Completed' && isRecurringCompletionOverdue(task);
      const activeTimer = recurringTimerInfo(task);
      const isOverdue = isRecurringTaskOverdue(task) && !isCompleted;
      const canAct = !isCompleted;
      const status = isNa ? 'Not Applicable'
        : isCompleted ? (completedOverdue ? 'Completed (Overdue)' : 'Completed')
          : activeTimer ? (activeTimer.overdue ? 'Overdue' : 'In Progress')
            : checkpoints.length === 0 ? (isOverdue ? 'Pending (overdue)' : 'Pending')
              : `Pending (${completedIds.length}/${checkpoints.length} done)${isOverdue ? ' — overdue' : ''}`;

      const pillClass = isNa ? 'pill-InProgress'
        : isCompleted ? (completedOverdue ? 'pill-Rejected' : 'pill-Completed')
          : activeTimer ? (activeTimer.overdue ? 'pill-Rejected' : 'pill-InProgress')
            : isOverdue ? 'pill-Rejected'
              : 'pill-In-Progress';

      card.innerHTML = `
        <div class="task-card-header">
          <span class="pill ${pillClass}"${activeTimer ? ` data-recurring-status-due="${escapeHtml(activeTimer.dueAt)}"` : ''}>${escapeHtml(status)}</span>
          <span style="font-size:12px;color:#888">${escapeHtml(freqLabel(task))}</span>
        </div>
        <div class="task-card-body">
          <div class="task-detail-line"><strong>${escapeHtml(task.description ?? '')}</strong></div>
          ${task.project ? `<div class="task-detail-line"><span class="task-detail-label">Project:</span> ${escapeHtml(task.project.name)}</div>` : ''}
          ${task.task_type ? `<div class="task-detail-line"><span class="task-detail-label">Type:</span> ${escapeHtml(task.task_type.name)}</div>` : ''}
          <div class="task-detail-line"><span class="task-detail-label">Planned date:</span> ${escapeHtml(fmtDateOnly(task.due_date))}</div>
          ${recurringTimerMarkup(task)}
        </div>
        ${canAct ? `<div class="task-card-actions" style="display:flex;gap:8px;flex-wrap:wrap"></div>` : ''}
      `;

      if (canAct) {
        const actions = card.querySelector('.task-card-actions');
        appendRecurringActionButtons(actions, task, inst, checkpoints, refreshFn);
      }

      return card;
    }

    // ─── Boot recurring modal once DOM is ready ───────────────────────────────────
    __tfReadyFns.push(() => {
      initRecurringModal();
      const applyFilters = () => renderCurrentRecurringView();
      document.getElementById('recurring-filter-apply')?.addEventListener('click', applyFilters);
      document.getElementById('clearRecurringFilters')?.addEventListener('click', () => {
        ['q', 'project', 'type', 'status', 'from', 'to'].forEach((field) => {
          const control = document.getElementById(`recurring-filter-${field}`);
          if (control) control.value = '';
        });
        applyFilters();
      });
      ['project', 'type', 'status', 'from', 'to'].forEach((field) => {
        document.getElementById(`recurring-filter-${field}`)?.addEventListener('change', applyFilters);
      });
      let debounce;
      document.getElementById('recurring-filter-q')?.addEventListener('input', () => {
        clearTimeout(debounce);
        debounce = setTimeout(applyFilters, 320);
      });
    });

    // Fills the Department/Employee/Task Type/Project selects inside the
    // recurring-task modal from state.master. Called directly from
    // loadMasterData() once master data has loaded (not via monkey-patching —
    // that previously broke silently if this file loaded after the dropdowns
    // were first read).
    function fillRecurringDropdowns() {
      if (!state.master) return;
      fillSelect(recEls.department(), state.master.departments, { placeholder: 'Select Department' });
      fillSelect(recEls.taskType(), state.master.taskTypes, {
        placeholder: 'Select Task Type',
        extraOption: { value: '__add_new__', label: '+ Add new task type…' }
      });
      fillSelect(recEls.project(), state.master.taskProjects, { placeholder: 'Select Project' });
      syncRecurringEmployeeDropdown();
      const deptSel = recEls.department();
      if (deptSel && !deptSel.dataset.deptFilterBound) {
        deptSel.dataset.deptFilterBound = '1';
        deptSel.addEventListener('change', syncRecurringEmployeeDropdown);
      }
    }
    // ═══════════════════════════════════════════════════════════════════
    // ─── DRAWINGS MODULE ───────────────────────────────────────────────
    // ═══════════════════════════════════════════════════════════════════

    const ADD_FOLDER_TYPE_VALUE = '__add_folder_type__';
    let drawingFolderTypes = [];

    function parseDrawingFolderSelection(files, requireMetadata = true) {
      const groups = new Map();
      const parseDate = (value) => {
        const match = /^(\d{2})[.-](\d{2})[.-](\d{4})$/.exec(value);
        if (!match) return null;
        const [, day, month, year] = match;
        const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
        if (date.toISOString().slice(0, 10) !== `${year}-${month}-${day}`) return null;
        return `${year}-${month}-${day}`;
      };
      const parseSerialDateName = (value, isFileName) => {
        const name = isFileName ? value.replace(/\.[^.]+$/, '') : value;
        const match = /^\s*\d+\s*\)\s*(\d{2})\.(\d{2})\.(\d{4})\s*-\s*(.+?)\s*$/.exec(name);
        if (!match) return null;
        const date = parseDate(`${match[1]}.${match[2]}.${match[3]}`);
        if (!date || !match[4]) return null;
        return { date, subCat1: match[4].trim() };
      };

      for (const entry of files) {
        const file = entry.file || entry;
        const relativePath = String(entry.relativePath || file.webkitRelativePath || '')
          .replace(/\\/g, '/');
        const pathParts = String(relativePath || file.name)
          .replace(/\\/g, '/')
          .split('/')
          .filter(Boolean);
        const folderParts = relativePath ? pathParts.slice(0, -1) : [];
        let metadata = null;

        const dateIndex = folderParts.findIndex((part) => parseDate(part));
        if (dateIndex >= 0) {
          const descendants = folderParts.slice(dateIndex + 1);
          if (!descendants[0] || descendants.length > 3) {
            return {
              error: 'Expected folders in this order: DD.MM.YYYY / Category / Sub Category 1 / Sub Category 2 / files.',
            };
          }
          metadata = {
            date: parseDate(folderParts[dateIndex]),
            category: descendants[0],
            subCat1: descendants[1] || '',
            subCat2: descendants[2] || '',
            folderPath: folderParts
              .slice(0, dateIndex + 1 + descendants.length)
              .join('/'),
          };
        } else {
          const namedFolderIndex = folderParts.findIndex((part) => parseSerialDateName(part, false));
          if (namedFolderIndex >= 0) {
            const parsedName = parseSerialDateName(folderParts[namedFolderIndex], false);
            const folderPathParts = folderParts.slice(0, namedFolderIndex + 1);
            if (folderParts[namedFolderIndex + 1]) {
              folderPathParts.push(folderParts[namedFolderIndex + 1]);
            }
            metadata = {
              ...parsedName,
              category: folderParts[namedFolderIndex - 1] || null,
              subCat2: folderParts[namedFolderIndex + 1] || '',
              folderPath: folderPathParts.join('/'),
            };
          } else {
            const parsedFileName = parseSerialDateName(pathParts[pathParts.length - 1] || '', true);
            if (parsedFileName) {
              metadata = {
                ...parsedFileName,
                category: folderParts[folderParts.length - 1] || null,
                subCat2: '',
                folderPath: folderParts.join('/'),
              };
            }
          }
        }

        if (!metadata) {
          if (requireMetadata) {
            return {
              error: `Could not detect metadata in "${relativePath || file.name}". Use a parent Category folder and folders named like "02) 23.03.2026-GROUND BEAM PLAN".`,
            };
          }
          return { metadata: null };
        }

        const key = JSON.stringify([
          metadata.folderPath,
          metadata.date,
          metadata.category,
          metadata.subCat1,
          metadata.subCat2,
        ]);
        if (!groups.has(key)) {
          groups.set(key, { ...metadata, files: [], completedChunks: [] });
        }
        groups.get(key).files.push(file);
      }

      const parsedGroups = [...groups.values()].sort((a, b) =>
        a.folderPath.localeCompare(b.folderPath),
      );
      parsedGroups.forEach((group) =>
        group.files.sort((a, b) => a.name.localeCompare(b.name)),
      );
      return {
        groups: parsedGroups,
        metadata: parsedGroups.length === 1 ? parsedGroups[0] : null,
      };
    }

    function readDroppedEntry(entry, parentPath = '') {
      return new Promise((resolve, reject) => {
        if (entry.isFile) {
          entry.file(
            (file) => resolve([{ file, relativePath: `${parentPath}${file.name}` }]),
            reject,
          );
          return;
        }
        if (!entry.isDirectory) {
          resolve([]);
          return;
        }

        const reader = entry.createReader();
        const children = [];
        const readBatch = () => {
          reader.readEntries(
            (entries) => {
              if (entries.length) {
                children.push(...entries);
                readBatch();
                return;
              }
              Promise.all(
                children.map((child) =>
                  readDroppedEntry(child, `${parentPath}${entry.name}/`),
                ),
              )
                .then((nestedFiles) => resolve(nestedFiles.flat()))
                .catch(reject);
            },
            reject,
          );
        };
        readBatch();
      });
    }

    async function readDroppedHandle(handle, parentPath = '') {
      if (handle.kind === 'file') {
        const file = await handle.getFile();
        return [{ file, relativePath: `${parentPath}${handle.name}` }];
      }
      if (handle.kind !== 'directory') return [];

      const files = [];
      for await (const [, child] of handle.entries()) {
        files.push(...await readDroppedHandle(child, `${parentPath}${handle.name}/`));
      }
      return files;
    }

    // ─── Upload Files View ──────────────────────────────────────────────
    function renderDrawingAddView() {
      const view = document.getElementById('view-drawings-add');
      if (!view) return;

      const form = view.querySelector('#drawingForm');
      const msgEl = view.querySelector('#drawingFormMsg');
      if (!form) return;

      const typeSel = view.querySelector('#drw-folder-type');
      const projectSel = view.querySelector('#drw-project');
      const fileInput = view.querySelector('#drw-files');
      const fileHint = view.querySelector('#drw-file-upload-hint');
      const folderInput = view.querySelector('#drw-folder-input');
      const folderPicker = view.querySelector('#drw-folder-picker');
      const folderUploadBtn = view.querySelector('#drw-folder-upload-btn');
      const folderStatus = view.querySelector('#drw-folder-status');
      const batchModal = view.querySelector('#drw-batch-modal');
      const batchList = view.querySelector('#drw-batch-list');
      const batchSummary = view.querySelector('#drw-batch-summary');
      const batchProgress = view.querySelector('#drw-batch-progress');
      const batchCloseBtn = view.querySelector('#drw-batch-close');
      const batchCancelBtn = view.querySelector('#drw-batch-cancel');
      const batchUploadBtn = view.querySelector('#drw-batch-upload');
      const dropZone = view.querySelector('#drw-file-upload-box');
      const newTypeWrap = view.querySelector('#drw-new-folder-type-wrap');
      const newTypeInput = view.querySelector('#drw-new-folder-type');
      const addTypeBtn = view.querySelector('#drw-add-folder-type');
      const cancelTypeBtn = view.querySelector('#drw-cancel-folder-type');
      const drawingSubmitBtn = view.querySelector('#drawingSubmitBtn');
      let selectedFolderFiles = null;
      let selectedDrawingBatches = null;
      let batchStatusEls = [];
      let batchUploadInProgress = false;

      const setFolderStatus = (message, isError = false) => {
        if (!folderStatus) return;
        folderStatus.textContent = message;
        folderStatus.classList.toggle('is-error', isError);
      };

      const showDrawingSavePopup = (message) => {
        let popup = document.getElementById('drawing-save-popup');
        if (!popup) {
          popup = document.createElement('div');
          popup.id = 'drawing-save-popup';
          popup.setAttribute('role', 'status');
          popup.setAttribute('aria-live', 'polite');
          document.body.appendChild(popup);
        }
        popup.className = 'drawing-save-popup';
        popup.textContent = message;
        popup.hidden = false;
        clearTimeout(popup._hideTimer);
        popup._hideTimer = window.setTimeout(() => {
          popup.hidden = true;
        }, 5000);
      };

      const applyFolderMetadata = (metadata, fileCount, source) => {
        if (metadata.category) {
          const categorySelect = view.querySelector('#drw-category');
          const match = Array.from(categorySelect.options).find(
            (option) =>
              option.value.trim().toLowerCase() === metadata.category.toLowerCase() ||
              option.textContent.trim().toLowerCase() === metadata.category.toLowerCase(),
          );
          if (match) {
            categorySelect.value = match.value;
          } else {
            const option = new Option(metadata.category, metadata.category);
            categorySelect.add(option);
            categorySelect.value = option.value;
          }
        }
        view.querySelector('#drw-sub1').value = metadata.subCat1;
        view.querySelector('#drw-sub2').value = metadata.subCat2;
        view.querySelector('#drw-date').value = metadata.date;

        const categoryMessage = metadata.category
          ? `Category: ${metadata.category}`
          : 'Category is not in the folder name; select it manually.';
        setFolderStatus(
          `Detected from ${source}: ${metadata.date} · ${metadata.subCat1} · ${categoryMessage} · ${fileCount} file${fileCount === 1 ? '' : 's'}. Review fields before uploading.`,
        );
      };

      const setBatchProgress = (message) => {
        if (batchProgress) batchProgress.textContent = message;
      };

      const setBatchGroupStatus = (index, message) => {
        const status = batchStatusEls[index];
        if (status) status.textContent = message;
      };

      const openBatchPreview = (groups) => {
        if (!groups.length) {
          setFolderStatus('No uploadable folders were found.', true);
          return;
        }
        selectedDrawingBatches = groups;
        selectedFolderFiles = groups.flatMap((group) => group.files);
        const fileCount = selectedFolderFiles.length;
        const firstGroup = groups[0];
        const fallbackCategory = view.querySelector('#drw-category').value;
        groups.forEach((group) => {
          if (!group.category && fallbackCategory) group.category = fallbackCategory;
        });
        if (firstGroup) {
          applyFolderMetadata(firstGroup, fileCount, 'folder names');
          setFolderStatus(
            `${groups.length} folder${groups.length === 1 ? '' : 's'} · ${fileCount} files selected. Review the folder list in the popup before uploading.`,
          );
        }

        if (!batchModal || !batchList) return;
        batchList.replaceChildren();
        batchStatusEls = [];
        groups.forEach((group, index) => {
          const details = document.createElement('details');
          details.className = 'drw-batch-folder';
          details.open = true;

          const summary = document.createElement('summary');
          const folderName = document.createElement('span');
          folderName.className = 'drw-batch-folder-name';
          folderName.textContent = group.folderPath || `Folder ${index + 1}`;
          const fileCountLabel = document.createElement('span');
          fileCountLabel.className = 'drw-batch-folder-count';
          fileCountLabel.textContent = `${group.files.length} file${group.files.length === 1 ? '' : 's'}`;
          summary.append(folderName, fileCountLabel);
          details.appendChild(summary);

          const metadata = document.createElement('p');
          metadata.className = 'drw-batch-folder-meta';
          metadata.textContent = [
            group.date,
            group.category || 'Category not detected',
            group.subCat1,
            group.subCat2,
          ].filter(Boolean).join(' · ');
          details.appendChild(metadata);

          const status = document.createElement('p');
          status.className = 'drw-batch-folder-status';
          status.textContent = 'Ready to upload';
          batchStatusEls.push(status);
          details.appendChild(status);

          const fileList = document.createElement('ul');
          fileList.className = 'drw-batch-file-list';
          group.files.forEach((file) => {
            const item = document.createElement('li');
            item.textContent = file.name;
            fileList.appendChild(item);
          });
          details.appendChild(fileList);
          batchList.appendChild(details);
        });
        if (batchSummary) {
          batchSummary.textContent =
            `${groups.length} folder${groups.length === 1 ? '' : 's'} selected · ${fileCount} file${fileCount === 1 ? '' : 's'} total`;
        }
        setBatchProgress('');
        batchModal.hidden = false;
        updateFolderMode();
      };

      const getDrawingStoragePath = (siteName, drawingDate, category, fileName) => {
        const [year, month, day] = String(drawingDate || '').split('-');
        if (!year || !month || !day) throw new Error('Please select a valid drawing date.');
        const site = String(siteName || '')
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 63) || 'site';
        const safeCategory = String(category || 'Uncategorised')
          .trim()
          .replace(/[^a-zA-Z0-9_-]+/g, '_')
          .replace(/^_+|_+$/g, '') || 'files';
        const safeName = String(fileName || 'file').replace(/[^a-zA-Z0-9_.-]/g, '_');
        return sanitizeStorageKey(
          `${site}/drawings/${year}/${month}/${day}/${safeCategory}/${safeName}`,
        );
      };

      const uploadDrawingFiles = async ({
        projectId,
        siteName,
        category,
        subCat1,
        subCat2,
        subCat3 = '',
        drawingDate,
        headId,
        revision,
        remarks,
        files,
        uploadState,
        onFileUploading,
        onFileUploaded,
        onSavingRecord,
        onRecordCreated,
      }) => {
        uploadState.uploadedPaths ||= [];
        const uploaded = new Set(uploadState.uploadedPaths);
        for (const file of files) {
          const path = getDrawingStoragePath(siteName, drawingDate, category, file.name);
          if (uploaded.has(path)) continue;
          if (onFileUploading) onFileUploading(file);
          await uploadViaApi({
            path,
            blob: file,
            contentType: file.type || 'application/octet-stream',
            bucket: 'site-files',
          });
          uploaded.add(path);
          uploadState.uploadedPaths.push(path);
          if (onFileUploaded) onFileUploaded(file);
        }

        if (uploadState.recordCreated) return;
        if (onSavingRecord) onSavingRecord();
        await api('/drawings/commit', {
          method: 'POST',
          body: {
            project_id: projectId,
            category,
            sub_cat_1: subCat1 || '',
            sub_cat_2: subCat2 || '',
            sub_cat_3: subCat3 || '',
            drawing_date: drawingDate,
            head_id: headId,
            revision: revision || 'R0',
            remarks: remarks || '',
            file_paths: uploadState.uploadedPaths,
          },
        });
        uploadState.recordCreated = true;
        if (onRecordCreated) onRecordCreated();
      };

      const uploadDrawingBatches = async (projectId, siteName) => {
        if (!selectedDrawingBatches?.length) return false;
        const headId = view.querySelector('#drw-head').value;
        if (!headId) {
          msgEl.textContent = 'Please select a head / reviewer before uploading.';
          msgEl.hidden = false;
          return true;
        }

        const revision = view.querySelector('#drw-revision').value || 'R0';
        const remarks = view.querySelector('#drw-remarks').value;
        const totalOperations = selectedDrawingBatches.reduce(
          (total, group) => total + group.files.length + 1,
          0,
        );
        let completedOperations = selectedDrawingBatches.reduce(
          (total, group) => total + (group.uploadedPaths || []).length + (group.recordCreated ? 1 : 0),
          0,
        );
        let currentGroupIndex = 0;
        batchUploadInProgress = true;
        if (batchUploadBtn) batchUploadBtn.disabled = true;
        if (batchCloseBtn) batchCloseBtn.disabled = true;
        if (batchCancelBtn) batchCancelBtn.disabled = true;
        if (drawingSubmitBtn) drawingSubmitBtn.disabled = true;

        try {
          for (let groupIndex = 0; groupIndex < selectedDrawingBatches.length; groupIndex++) {
            currentGroupIndex = groupIndex;
            const group = selectedDrawingBatches[groupIndex];
            group.uploadedPaths ||= [];
            await uploadDrawingFiles({
              projectId,
              siteName,
              category: group.category || view.querySelector('#drw-category').value,
              subCat1: group.subCat1,
              subCat2: group.subCat2,
              drawingDate: group.date,
              headId,
              revision,
              remarks,
              files: group.files,
              uploadState: group,
              onFileUploading: (file) => {
                setBatchGroupStatus(groupIndex, `Uploading ${file.name}`);
                setBatchProgress(
                  `Uploading folder ${groupIndex + 1} of ${selectedDrawingBatches.length} · file ${completedOperations + 1} of ${totalOperations}`,
                );
              },
              onFileUploaded: () => { completedOperations++; },
              onSavingRecord: () => {
                setBatchGroupStatus(groupIndex, 'Saving drawing record…');
                setBatchProgress(
                  `Saving folder ${groupIndex + 1} of ${selectedDrawingBatches.length} · ${completedOperations + 1} of ${totalOperations}`,
                );
              },
              onRecordCreated: () => { completedOperations++; },
            });
            setBatchGroupStatus(groupIndex, `Uploaded ${group.files.length} file${group.files.length === 1 ? '' : 's'}`);
          }

          const totalFiles = selectedDrawingBatches.reduce(
            (total, group) => total + group.files.length,
            0,
          );
          batchModal.hidden = true;
          fileInput.value = '';
          folderInput.value = '';
          selectedFolderFiles = null;
          selectedDrawingBatches = null;
          setFolderStatus('');
          showDrawingSavePopup(
            `Drawing saved ✅ · ${totalFiles} file${totalFiles === 1 ? '' : 's'} uploaded`,
          );
          return true;
        } catch (error) {
          setBatchGroupStatus(currentGroupIndex, 'Upload failed; retry to continue.');
          setBatchProgress(
            `Upload stopped: ${error?.message || 'upload failed'}. Uploaded files are retained; retry to continue.`,
          );
          throw error;
        } finally {
          batchUploadInProgress = false;
          if (batchUploadBtn) batchUploadBtn.disabled = false;
          if (batchCloseBtn) batchCloseBtn.disabled = false;
          if (batchCancelBtn) batchCancelBtn.disabled = false;
          updateFolderMode();
        }
      };

      const updateFolderMode = () => {
        const selected = drawingFolderTypes.find((type) => type.id === typeSel.value);
        const isDrawing = String(selected?.name || '').trim().toLowerCase() === 'drawing';
        const showFiles = !!selected;
        const toggle = (id, visible) => {
          const el = view.querySelector(`#${id}`);
          if (el) el.hidden = !visible;
        };
        toggle('drw-drawing-category-section', isDrawing);
        toggle('drw-drawing-date-field', isDrawing);
        toggle('drw-document-date-field', showFiles && !isDrawing);
        toggle('drw-drawing-head-field', isDrawing);
        toggle('drw-remarks-field', isDrawing);
        toggle('drw-document-info-field', showFiles && !isDrawing);
        toggle('drw-revision-field', isDrawing);
        toggle('drw-files-field', showFiles);
        if (folderPicker) folderPicker.hidden = !isDrawing;
        if (!isDrawing && selectedFolderFiles) {
          selectedFolderFiles = null;
          selectedDrawingBatches = null;
          folderInput.value = '';
          if (batchModal) batchModal.hidden = true;
          setFolderStatus('');
        }

        const projectLabel = view.querySelector('#drw-project-label-text');
        if (projectLabel) projectLabel.textContent = isDrawing ? 'Project Name' : 'Site Name';
        const fileLabel = view.querySelector('#drw-files-label');
        if (fileLabel) fileLabel.textContent = isDrawing ? 'Upload Drawing File(s)' : 'Upload File(s)';
        if (fileHint) {
          fileHint.textContent = isDrawing
            ? 'Drag files or a Category folder here, or browse below to auto-fill drawing details.'
            : 'Drag and drop files here, or choose files using the file picker.';
        }
        const filesHelp = view.querySelector('#drw-files-help');
        if (filesHelp) {
          filesHelp.textContent = isDrawing
            ? 'Any file type is supported. Large files upload directly to storage. Select a Category folder containing dated folders; files are previewed by folder.'
            : 'Uploaded files and info will be available in the client portal for this site.';
        }
        fileInput.accept = '';
        fileInput.required = showFiles && !isDrawing;
        view.querySelector('#drw-category').required = isDrawing;
        view.querySelector('#drw-date').required = isDrawing;
        view.querySelector('#drw-document-date').required = showFiles && !isDrawing;
        view.querySelector('#drw-head').required = isDrawing;
        const additionalLabel = view.querySelector('#drw-additional-label');
        if (additionalLabel) additionalLabel.textContent = isDrawing ? 'Additional Info' : 'File Details';
        if (drawingSubmitBtn) {
          drawingSubmitBtn.textContent = isDrawing ? '💾 Save Drawing' : 'Upload Files';
          drawingSubmitBtn.disabled =
            !showFiles ||
            (isDrawing &&
              !selectedDrawingBatches?.length &&
              !fileInput.files?.length);
        }
      };

      api('/master/projects').then(projects => {
        if (projectSel) fillSelect(projectSel, projects || [], { placeholder: '-- Select Site --' });
      }).catch(() => { });

      api('/master/verifiers').then(users => {
        const headSel = view.querySelector('#drw-head');
        if (headSel) fillSelect(headSel, users || [], { placeholder: '-- Select Head --', labelKey: 'full_name' });
      }).catch(() => { });

      api('/drawings/folder-types').then((types) => {
        drawingFolderTypes = Array.isArray(types) ? types : [];
        fillSelect(typeSel, drawingFolderTypes, {
          placeholder: '-- Select Folder Type --',
          extraOption: { value: ADD_FOLDER_TYPE_VALUE, label: '+ Add new folder type…' },
        });
        updateFolderMode();
      }).catch((err) => {
        msgEl.textContent = err.message || 'Could not load folder types';
        msgEl.hidden = false;
      });

      if (form.dataset.tfDrawingBound !== '1') {
        form.dataset.tfDrawingBound = '1';
        const closeBatchPreview = () => {
          if (!batchUploadInProgress && batchModal) batchModal.hidden = true;
        };
        batchCloseBtn?.addEventListener('click', closeBatchPreview);
        batchCancelBtn?.addEventListener('click', closeBatchPreview);
        batchModal?.addEventListener('click', (event) => {
          if (event.target === batchModal) closeBatchPreview();
        });
        batchUploadBtn?.addEventListener('click', () => {
          if (!form.reportValidity()) return;
          form.requestSubmit();
        });
        if (dropZone) {
          const clearDragState = () => dropZone.classList.remove('is-drag-over');
          dropZone.addEventListener('dragenter', (event) => {
            event.preventDefault();
            dropZone.classList.add('is-drag-over');
          });
          dropZone.addEventListener('dragover', (event) => {
            event.preventDefault();
            if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
            dropZone.classList.add('is-drag-over');
          });
          dropZone.addEventListener('dragleave', (event) => {
            if (!dropZone.contains(event.relatedTarget)) clearDragState();
          });
          dropZone.addEventListener('drop', async (event) => {
            event.preventDefault();
            clearDragState();
            const dataTransfer = event.dataTransfer;
            const items = Array.from(dataTransfer?.items || []);
            const entries = items
              .map((item) => item.webkitGetAsEntry?.())
              .filter(Boolean);
            const directoryEntries = entries.filter((entry) => entry.isDirectory);
            const directoryHandles = [];
            let handleError = null;
            if (!directoryEntries.length) {
              for (const item of items) {
                if (typeof item.getAsFileSystemHandle !== 'function') continue;
                try {
                  const handle = await item.getAsFileSystemHandle();
                  if (handle?.kind === 'directory') directoryHandles.push(handle);
                } catch (error) {
                  handleError = error;
                  console.error('Could not inspect dropped drawing item:', error);
                }
              }
            }

            if (directoryEntries.length || directoryHandles.length) {
              const selectedType = drawingFolderTypes.find((type) => type.id === typeSel.value);
              if (String(selectedType?.name || '').trim().toLowerCase() !== 'drawing') {
                setFolderStatus('Folder drag-and-drop is available for Drawing uploads.', true);
                return;
              }
              selectedFolderFiles = null;
              selectedDrawingBatches = null;
              fileInput.value = '';
              folderInput.value = '';
              updateFolderMode();
              setFolderStatus('Reading dropped folder…');
              try {
                const nestedFiles = (await Promise.all(
                  directoryEntries.map((entry) => readDroppedEntry(entry))
                    .concat(directoryHandles.map((handle) => readDroppedHandle(handle))),
                )).flat();
                if (!nestedFiles.length) {
                  setFolderStatus('The dropped folder contains no files.', true);
                  updateFolderMode();
                  return;
                }
                const result = parseDrawingFolderSelection(
                  nestedFiles.map(({ file, relativePath }) => ({
                    file,
                    name: file.name,
                    relativePath,
                  })),
                );
                if (result.error) {
                  setFolderStatus(result.error, true);
                  updateFolderMode();
                  return;
                }
                selectedFolderFiles = nestedFiles.map(({ file }) => file);
                openBatchPreview(result.groups);
              } catch (error) {
                console.error('Could not read dropped drawing folder:', error);
                setFolderStatus(
                  error?.message || 'Could not read the dropped folder. Try the folder picker instead.',
                  true,
                );
                updateFolderMode();
              }
              return;
            }

            const droppedFiles = Array.from(dataTransfer?.files || []);
            if (!droppedFiles.length) {
              const details = handleError?.message ? ` ${handleError.message}` : '';
              setFolderStatus(
                `Could not read the dropped folder. Try Choose Category Folder (Auto-fill) instead.${details}`,
                true,
              );
              return;
            }
            selectedFolderFiles = null;
            selectedDrawingBatches = null;
            folderInput.value = '';
            setFolderStatus('');
            const transfer = new DataTransfer();
            [...Array.from(fileInput.files || []), ...droppedFiles]
              .forEach((file) => transfer.items.add(file));
            fileInput.files = transfer.files;
            fileInput.dispatchEvent(new Event('change', { bubbles: true }));
          });
        }
        folderInput.setAttribute('webkitdirectory', '');
        folderInput.setAttribute('directory', '');
        folderUploadBtn.addEventListener('click', () => folderInput.click());
        folderInput.addEventListener('change', () => {
          const files = Array.from(folderInput.files || []);
          if (!files.length) return;
          folderInput.value = '';
          selectedFolderFiles = null;
          selectedDrawingBatches = null;
          fileInput.value = '';

          const result = parseDrawingFolderSelection(files);
          if (result.error) {
            setFolderStatus(result.error, true);
            updateFolderMode();
            return;
          }

          selectedFolderFiles = files;
          openBatchPreview(result.groups);
        });
        fileInput.addEventListener('change', () => {
          selectedFolderFiles = null;
          selectedDrawingBatches = null;
          if (batchModal) batchModal.hidden = true;
          folderInput.value = '';
          const files = Array.from(fileInput.files || []);
          if (!files.length) {
            setFolderStatus('');
            updateFolderMode();
            return;
          }
          const result = parseDrawingFolderSelection(files, false);
          if (result.error) {
            fileInput.value = '';
            setFolderStatus(result.error, true);
            updateFolderMode();
            return;
          }
          if (result.groups?.length > 1) {
            fileInput.value = '';
            setFolderStatus('Choose the parent Category folder to upload multiple dated folders together.', true);
            updateFolderMode();
            return;
          }
          if (result.metadata) {
            applyFolderMetadata(result.metadata, files.length, 'file name');
          } else {
            setFolderStatus('No folder metadata detected. Fill the drawing fields manually.');
          }
          updateFolderMode();
        });
        typeSel.addEventListener('change', () => {
          if (typeSel.value === ADD_FOLDER_TYPE_VALUE) {
            typeSel.value = '';
            newTypeWrap.hidden = false;
            newTypeInput.focus();
          }
          updateFolderMode();
        });

        addTypeBtn.addEventListener('click', async () => {
          const name = newTypeInput.value.trim();
          if (!name) {
            msgEl.textContent = 'Enter a folder type name';
            msgEl.hidden = false;
            return;
          }
          addTypeBtn.disabled = true;
          msgEl.hidden = true;
          try {
            const created = await api('/drawings/folder-types', {
              method: 'POST',
              body: { name },
            });
            drawingFolderTypes = [...drawingFolderTypes, created];
            window.__tfDeliverableFolderTypes = drawingFolderTypes;
            window.dispatchEvent(new CustomEvent('tf-site-deliverable-folder-types', {
              detail: drawingFolderTypes,
            }));
            fillSelect(typeSel, drawingFolderTypes, {
              placeholder: '-- Select Folder Type --',
              extraOption: { value: ADD_FOLDER_TYPE_VALUE, label: '+ Add new folder type…' },
            });
            typeSel.value = created.id;
            newTypeInput.value = '';
            newTypeWrap.hidden = true;
            updateFolderMode();
          } catch (err) {
            msgEl.textContent = err.message || 'Could not add folder type';
            msgEl.hidden = false;
          } finally {
            addTypeBtn.disabled = false;
          }
        });

        cancelTypeBtn.addEventListener('click', () => {
          newTypeInput.value = '';
          newTypeWrap.hidden = true;
          typeSel.value = '';
          updateFolderMode();
        });

        typeSel.addEventListener('change', updateFolderMode);
        const resetBtn = view.querySelector('#drawingResetBtn');
        if (resetBtn) resetBtn.addEventListener('click', () => {
          form.reset();
          selectedFolderFiles = null;
          selectedDrawingBatches = null;
          folderInput.value = '';
          if (batchModal) batchModal.hidden = true;
          setFolderStatus('');
          newTypeWrap.hidden = true;
          msgEl.hidden = true;
          updateFolderMode();
        });

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          msgEl.hidden = true;

          const folderType = drawingFolderTypes.find((type) => type.id === typeSel.value);
          const project_id = projectSel.value;
          const siteName = projectSel.selectedOptions[0]?.textContent.trim() || '';
          if (!folderType || !project_id) {
            msgEl.textContent = 'Please select a folder type and site';
            msgEl.hidden = false;
            return;
          }

          const isDrawing = folderType.name.trim().toLowerCase() === 'drawing';
          try {
            if (isDrawing && selectedDrawingBatches?.length) {
              const handled = await uploadDrawingBatches(project_id, siteName);
              if (handled) return;
            }
            const fd = new FormData();
            if (isDrawing) {
              const files = selectedFolderFiles || Array.from(fileInput.files || []);
              if (!files.length) {
                msgEl.textContent = 'Select at least one drawing file before uploading.';
                msgEl.hidden = false;
                return;
              }
              fd.append('project_id', project_id);
              fd.append('category', view.querySelector('#drw-category').value);
              fd.append('sub_cat_1', view.querySelector('#drw-sub1').value);
              fd.append('sub_cat_2', view.querySelector('#drw-sub2').value);
              fd.append('sub_cat_3', view.querySelector('#drw-sub3').value);
              fd.append('drawing_date', view.querySelector('#drw-date').value);
              fd.append('head_id', view.querySelector('#drw-head').value);
              fd.append('revision', view.querySelector('#drw-revision').value || 'R0');
              fd.append('remarks', view.querySelector('#drw-remarks').value);
              await uploadDrawingFiles({
                projectId: project_id,
                siteName,
                category: view.querySelector('#drw-category').value,
                subCat1: view.querySelector('#drw-sub1').value,
                subCat2: view.querySelector('#drw-sub2').value,
                subCat3: view.querySelector('#drw-sub3').value,
                drawingDate: view.querySelector('#drw-date').value,
                headId: view.querySelector('#drw-head').value,
                revision: view.querySelector('#drw-revision').value || 'R0',
                remarks: view.querySelector('#drw-remarks').value,
                files,
                uploadState: {},
              });
              showDrawingSavePopup('Drawing saved ✅');
            } else {
              const documentDate = view.querySelector('#drw-document-date').value;
              if (!documentDate) {
                msgEl.textContent = 'Please select the date received';
                msgEl.hidden = false;
                return;
              }
              const files = Array.from(fileInput.files || []);
              if (!files.length || files.length > 20) {
                msgEl.textContent = 'Please choose between 1 and 20 files';
                msgEl.hidden = false;
                return;
              }
              const slug = (value, fallback) => String(value || '')
                .trim()
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-+|-+$/g, '')
                .slice(0, 63) || fallback;
              const folder = `${slug(siteName, 'site')}/${slug(folderType.name, 'files')}/${documentDate.replace(/-/g, '/')}`;
              const stamp = Date.now();
              const uploadedFiles = [];
              drawingSubmitBtn.disabled = true;
              try {
                for (const [index, file] of files.entries()) {
                  drawingSubmitBtn.textContent = `Uploading ${index + 1}/${files.length}…`;
                  const safeName = file.name.replace(/[^a-zA-Z0-9_.-]/g, '_');
                  // Time stamp keeps an older file with the same name from being overwritten.
                  const path = sanitizeStorageKey(`${folder}/${stamp}-${index}-${safeName}`);
                  await uploadViaApi({
                    path,
                    blob: file,
                    contentType: file.type || 'application/octet-stream',
                    bucket: 'site-files',
                  });
                  uploadedFiles.push({ name: file.name, path });
                }
                await api('/drawings/site-documents/commit', {
                  method: 'POST',
                  body: {
                    site_name: siteName,
                    folder_type_id: folderType.id,
                    document_date: documentDate,
                    info: view.querySelector('#drw-document-info').value,
                    files: uploadedFiles,
                  },
                });
              } finally {
                drawingSubmitBtn.disabled = false;
                drawingSubmitBtn.textContent = 'Upload Files';
              }
              showToast(`${folderType.name} files uploaded ✅`, 'success');
            }
            fileInput.value = '';
            folderInput.value = '';
            selectedFolderFiles = null;
            selectedDrawingBatches = null;
            setFolderStatus('');
            updateFolderMode();
          } catch (err) {
            msgEl.textContent = err.message || 'Failed to upload files';
            msgEl.hidden = false;
          }
        });
      }

      updateFolderMode();
    }

    // ─── All Files View ──────────────────────────────────────────────────
    let allFilesCache = [];
    let allFilesDeliverableFilter = '';
    let allFilesDeliverableFolderType = '';
    let allFilesSelectedSite = document.getElementById('siteDeliverablesSite')?.value || '';

    function normalizeAllFileUrls(raw) {
      let files = raw;
      if (typeof files === 'string') {
        try { files = JSON.parse(files); } catch { files = [files]; }
      }
      if (!Array.isArray(files)) files = files ? [files] : [];
      const seen = new Set();
      return files.map((file, index) => {
        const url = typeof file === 'string'
          ? file
          : file?.url || file?.publicUrl || file?.public_url || file?.supabaseUrl;
        if (!url) return null;
        const urlName = String(url).split(/[?#]/)[0].split('/').pop();
        const name = typeof file === 'string'
          ? urlName?.replace(/^\d+[-_]/, '') || `File ${index + 1}`
          : file.name || file.caption || urlName || `File ${index + 1}`;
        const key = String(name).trim().toLowerCase();
        if (seen.has(key)) return null;
        seen.add(key);
        return { url, name };
      }).filter(Boolean);
    }

    function removeDuplicateFileRecords(records) {
      const unique = new Map();
      records.forEach((record) => {
        const dateKey = String(record.date || '').slice(0, 10);
        const attachmentKey = record.files
          .map((file) => file.name.trim().toLowerCase())
          .sort()
          .join('|');
        const key = [
          record.recordType,
          record.siteName.trim().toLowerCase(),
          record.folderType.trim().toLowerCase(),
          dateKey,
          record.info.trim().toLowerCase(),
          record.detail.trim().toLowerCase(),
          record.uploadedBy.trim().toLowerCase(),
          attachmentKey,
        ].join('::');
        const existing = unique.get(key);
        if (!existing) {
          record.recordIds = [record.id];
          unique.set(key, record);
          return;
        }
        existing.recordIds.push(record.id);
        const knownFiles = new Set(existing.files.map((file) => file.name.trim().toLowerCase()));
        record.files.forEach((file) => {
          const fileKey = file.name.trim().toLowerCase();
          if (!knownFiles.has(fileKey)) {
            knownFiles.add(fileKey);
            existing.files.push(file);
          }
        });
      });
      return [...unique.values()];
    }

    async function loadAllFiles() {
      const view = document.getElementById('view-drawings-all');
      if (!view) return;
      const explorer = view.querySelector('#allFilesExplorer');
      const tableWrap = view.querySelector('#allFilesTableWrap');
      if (explorer) explorer.innerHTML = '<div class="af-empty">Loading files…</div>';
      if (tableWrap) tableWrap.hidden = true;

      try {
        const [drawings, siteDocuments] = await Promise.all([
          api('/drawings'),
          api('/drawings/site-documents'),
        ]);
        allFilesCache = removeDuplicateFileRecords([
          ...(Array.isArray(drawings) ? drawings : []).map((drawing) => ({
            id: drawing.id,
            recordType: 'drawing',
            siteName: drawing.project?.name || '—',
            siteKey: drawing.project?.name || '',
            folderType: 'Drawing',
            date: drawing.drawing_date || drawing.created_at,
            info: drawing.remarks || '',
            detail: [
              drawing.category,
              drawing.sub_cat_1,
              drawing.sub_cat_2,
              drawing.sub_cat_3,
              drawing.revision ? `Rev ${drawing.revision}` : '',
            ].filter(Boolean).join(' · '),
            uploadedBy: drawing.added_by_user?.full_name || '',
            files: normalizeAllFileUrls(drawing.file_urls || (drawing.file_url ? [drawing.file_url] : [])),
          })),
          ...(Array.isArray(siteDocuments) ? siteDocuments : []).map((document) => ({
            id: document.id,
            recordType: 'site-document',
            siteName: document.site_name || '—',
            siteKey: document.site_name || '',
            folderType: document.folder_type || 'File',
            date: document.document_date || document.created_at,
            info: document.info || '',
            detail: '',
            uploadedBy: document.uploaded_by || '',
            files: normalizeAllFileUrls(document.file_urls),
          })),
        ].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0)));

        const siteFilter = view.querySelector('#drwFilterProject');
        const selectedSite = siteFilter.value;
        const sites = [...new Map(allFilesCache
          .filter((file) => file.siteKey)
          .map((file) => [file.siteKey.toLowerCase(), file.siteKey])).values()]
          .sort((a, b) => a.localeCompare(b));
        siteFilter.innerHTML = '<option value="">All Sites</option>';
        sites.forEach((site) => {
          const option = document.createElement('option');
          option.value = site;
          option.textContent = site;
          siteFilter.appendChild(option);
        });
        if (sites.some((site) => site.toLowerCase() === selectedSite.toLowerCase())) {
          siteFilter.value = sites.find((site) => site.toLowerCase() === selectedSite.toLowerCase());
        }

        const typeFilter = view.querySelector('#allFilesTypeFilter');
        const selectedType = typeFilter.value;
        const types = [...new Set(allFilesCache.map((file) => file.folderType))]
          .sort((a, b) => a.localeCompare(b));
        typeFilter.innerHTML = '<option value="">All Types</option>';
        types.forEach((type) => {
          const option = document.createElement('option');
          option.value = type;
          option.textContent = type;
          typeFilter.appendChild(option);
        });
        if (types.includes(selectedType)) typeFilter.value = selectedType;

        renderAllFiles();
      } catch (err) {
        if (explorer) {
          explorer.innerHTML = `<div class="af-empty"><strong>Could not load files</strong><span>${escapeHtml(err.message || 'Please try again.')}</span></div>`;
        }
        showToast(err.message || 'Could not load files', 'error');
      }
    }

    const allFilesExpandedSites = new Set();
    const allFilesExpandedCats = new Set();

    function countAttachments(list) {
      return list.reduce((sum, f) => sum + Math.max(1, f.files.length), 0);
    }

    function latestDateLabel(list) {
      let maxMs = 0;
      let best = '';
      list.forEach((f) => {
        if (!f.date) return;
        const ms = new Date(f.date).getTime() || 0;
        if (ms > maxMs) {
          maxMs = ms;
          best = f.date;
        }
      });
      return best ? fmtDate(best) : '—';
    }

    function buildFileSubRows(files, indentClass) {
      const rows = [];
      files.forEach((file) => {
        const dateLabel = file.date ? fmtDate(file.date) : '—';
        const detail = [file.detail, file.info].filter(Boolean).join(' · ');
        const uploadedBy = file.uploadedBy || '—';
        const ids = file.recordIds.map((id) => encodeURIComponent(id)).join(',');
        if (file.files.length === 0) {
          rows.push(`<tr class="af-row-file">
            <td colspan="2">
              <div class="af-name-cell ${indentClass}">
                <div>
                  <span class="af-file-title">${escapeHtml(file.folderType)}</span>
                  ${detail ? `<span class="af-file-sub">${escapeHtml(detail)}</span>` : ''}
                </div>
              </div>
            </td>
            <td><span class="all-files-muted">No attachment</span></td>
            <td>${escapeHtml(uploadedBy)}</td>
            <td class="all-files-date">${escapeHtml(dateLabel)}</td>
            <td class="all-files-actions-cell">
              <button type="button" class="all-file-delete" data-file-ids="${ids}" data-file-kind="${file.recordType}">Delete</button>
            </td>
          </tr>`);
        } else {
          file.files.forEach((attached) => {
            rows.push(`<tr class="af-row-file">
              <td colspan="2">
                <div class="af-name-cell ${indentClass}">
                  <div>
                    <span class="af-file-title">${escapeHtml(attached.name)}</span>
                    ${detail ? `<span class="af-file-sub">${escapeHtml(detail)}</span>` : ''}
                  </div>
                </div>
              </td>
              <td>
                <a class="af-file-open" href="${escapeHtmlAttribute(attached.url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtmlAttribute(attached.name)}">
                  Open
                </a>
              </td>
              <td>${escapeHtml(uploadedBy)}</td>
              <td class="all-files-date">${escapeHtml(dateLabel)}</td>
              <td class="all-files-actions-cell">
                <button type="button" class="all-file-delete" data-file-ids="${ids}" data-file-kind="${file.recordType}">Delete</button>
              </td>
            </tr>`);
          });
        }
      });
      return rows.join('');
    }

    function renderAllFiles() {
      const view = document.getElementById('view-drawings-all');
      if (!view) return;
      const explorer = view.querySelector('#allFilesExplorer');
      const tabsEl = view.querySelector('#allFilesCategoryTabs');
      const tableWrap = view.querySelector('#allFilesTableWrap');
      const countEl = view.querySelector('#drawingsCount');
      const siteSelect = view.querySelector('#drwFilterProject');
      const typeSelect = view.querySelector('#allFilesTypeFilter');
      const site = siteSelect ? siteSelect.value.trim().toLowerCase() : '';
      const sharedSite = allFilesSelectedSite.trim().toLowerCase();
      const normalizeSite = (value) => String(value || '')
        .toLowerCase()
        .replace(/\s+project\s*$/i, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
      const siteGroup = (window.__tfDeliverableSiteGroups || []).find(
        (group) => normalizeSite(group.name) === normalizeSite(allFilesSelectedSite),
      );
      const sharedSiteNames = new Set(
        (siteGroup?.siteNames || (allFilesSelectedSite ? [allFilesSelectedSite] : []))
          .map(normalizeSite),
      );
      const selectedType = typeSelect ? typeSelect.value : '';
      const query = view.querySelector('#allFilesSearch').value.trim().toLowerCase();

      const siteAndSearchFiles = allFilesCache.filter((file) => {
        if (site && file.siteName.toLowerCase() !== site) return false;
        if (sharedSite && !sharedSiteNames.has(normalizeSite(file.siteName))) return false;
        const folderType = String(file.folderType || '').toLowerCase();
        if (allFilesDeliverableFilter === 'drawings' && !folderType.includes('drawing')) return false;
        if (
          allFilesDeliverableFilter === 'folder-type' &&
          folderType !== allFilesDeliverableFolderType.trim().toLowerCase()
        ) return false;
        if (allFilesDeliverableFilter === 'photos') {
          const isPhoto = folderType.includes('photo') || file.files.some((attached) =>
            /\.(avif|gif|jpe?g|png|webp|heic|heif|bmp|tiff?)($|\?)/i.test(attached.name || '') ||
            /\.(avif|gif|jpe?g|png|webp|heic|heif|bmp|tiff?)($|\?)/i.test(attached.url || '')
          );
          if (!isPhoto) return false;
        }
        const searchable = [
          file.siteName, file.folderType, file.info, file.detail, file.uploadedBy,
          ...file.files.map((attached) => attached.name),
        ].join(' ').toLowerCase();
        return !query || searchable.includes(query);
      });

      const categoryCounts = new Map();
      siteAndSearchFiles.forEach((f) => {
        const key = f.folderType || 'Other';
        categoryCounts.set(key, (categoryCounts.get(key) || 0) + 1);
      });
      const categories = [...categoryCounts.keys()].sort((a, b) => a.localeCompare(b));
      if (tabsEl) {
        tabsEl.innerHTML = [
          `<button type="button" role="tab" aria-selected="${!selectedType}" class="${!selectedType ? 'active' : ''}" data-af-cat="">
            All categories <span class="all-files-category-count">${siteAndSearchFiles.length}</span>
          </button>`,
          ...categories.map((cat) => `
            <button type="button" role="tab" aria-selected="${selectedType === cat}" class="${selectedType === cat ? 'active' : ''}" data-af-cat="${escapeHtmlAttribute(cat)}">
              ${escapeHtml(cat)} <span class="all-files-category-count">${categoryCounts.get(cat)}</span>
            </button>
          `),
        ].join('');
      }

      const files = selectedType
        ? siteAndSearchFiles.filter((file) => (file.folderType || 'Other') === selectedType)
        : siteAndSearchFiles;

      if (countEl) countEl.textContent = `${files.length} ${files.length === 1 ? 'record' : 'records'}`;
      if (tableWrap) tableWrap.hidden = true;
      if (!explorer) return;

      if (!files.length) {
        explorer.innerHTML = `<div class="af-empty">
          <strong>${allFilesCache.length ? 'No matching files' : 'No files uploaded yet'}</strong>
          <span>${allFilesCache.length ? 'Try changing your search or filters.' : 'Uploaded drawings and site documents will appear here.'}</span>
        </div>`;
        return;
      }

      // Build Site groups
      const siteMap = new Map();
      files.forEach((f) => {
        const name = f.siteName || '—';
        if (!siteMap.has(name)) siteMap.set(name, []);
        siteMap.get(name).push(f);
      });
      const siteNames = [...siteMap.keys()].sort((a, b) => a.localeCompare(b));

      const bodyRows = [];
      siteNames.forEach((siteName) => {
        const siteFiles = siteMap.get(siteName);
        const catMap = new Map();
        siteFiles.forEach((f) => {
          const cat = f.folderType || 'Other';
          if (!catMap.has(cat)) catMap.set(cat, []);
          catMap.get(cat).push(f);
        });
        const catNames = [...catMap.keys()].sort((a, b) => a.localeCompare(b));
        const totalDocs = countAttachments(siteFiles);
        const isSiteOpen = !!site || !!query || allFilesExpandedSites.has(siteName);

        bodyRows.push(`<tr class="af-row-site${isSiteOpen ? ' is-open' : ''}" data-af-toggle-site="${escapeHtmlAttribute(siteName)}">
          <td colspan="2">
            <div class="af-name-cell">
              <span class="af-chevron" aria-hidden="true">▸</span>
              <span class="af-site-title">${escapeHtml(siteName)}</span>
            </div>
          </td>
          <td><span class="af-count-pill">${selectedType ? escapeHtml(selectedType) : `${catNames.length} categor${catNames.length === 1 ? 'y' : 'ies'}`}</span></td>
          <td><span class="af-count-pill">${totalDocs} file${totalDocs === 1 ? '' : 's'}</span></td>
          <td class="all-files-date">${escapeHtml(latestDateLabel(siteFiles))}</td>
          <td class="all-files-actions-cell"></td>
        </tr>`);

        if (!isSiteOpen) return;

        if (selectedType) {
          // Specific category selected from top tabs -> directly show that category's docs under the site
          bodyRows.push(buildFileSubRows(siteFiles, 'af-indent-file-flat'));
        } else {
          // All categories -> show category rows under the site, and docs under each expanded category
          catNames.forEach((cat) => {
            const catFiles = catMap.get(cat);
            const catKey = `${siteName}|||${cat}`;
            const isCatOpen = !!query || allFilesExpandedCats.has(catKey);
            const catDocs = countAttachments(catFiles);
            bodyRows.push(`<tr class="af-row-cat${isCatOpen ? ' is-open' : ''}" data-af-toggle-cat="${escapeHtmlAttribute(catKey)}">
              <td colspan="2">
                <div class="af-name-cell af-indent-cat">
                  <span class="af-chevron" aria-hidden="true">▸</span>
                  <span class="af-cat-title">${escapeHtml(cat)}</span>
                </div>
              </td>
              <td><span class="all-files-type">${escapeHtml(cat)}</span></td>
              <td><span class="af-count-pill">${catDocs} file${catDocs === 1 ? '' : 's'}</span></td>
              <td class="all-files-date">${escapeHtml(latestDateLabel(catFiles))}</td>
              <td class="all-files-actions-cell"></td>
            </tr>`);
            if (isCatOpen) {
              bodyRows.push(buildFileSubRows(catFiles, 'af-indent-file'));
            }
          });
        }
      });

      explorer.innerHTML = `<div class="af-tree-scroll">
        <table class="af-tree-table">
          <thead>
            <tr>
              <th colspan="2">Site / Category / File</th>
              <th>${selectedType ? 'File' : 'Category / File'}</th>
              <th>Count / Uploaded by</th>
              <th>Date</th>
              <th class="af-tree-col-actions">Actions</th>
            </tr>
          </thead>
          <tbody>${bodyRows.join('')}</tbody>
        </table>
      </div>`;
    }

    const allFilesViewRoot = document.getElementById('view-drawings-all');
    if (allFilesViewRoot && allFilesViewRoot.dataset.tfExplorerBound !== '1') {
      allFilesViewRoot.dataset.tfExplorerBound = '1';
      allFilesViewRoot.addEventListener('click', async (event) => {
        const tabBtn = event.target.closest('[data-af-cat]');
        if (tabBtn) {
          const typeSelect = document.getElementById('allFilesTypeFilter');
          if (typeSelect) typeSelect.value = tabBtn.dataset.afCat || '';
          renderAllFiles();
          return;
        }
        const deleteBtn = event.target.closest('.all-file-delete');
        if (deleteBtn) {
          event.stopPropagation();
          const isDrawing = deleteBtn.dataset.fileKind === 'drawing';
          const recordIds = deleteBtn.dataset.fileIds.split(',').filter(Boolean).map(decodeURIComponent);
          if (!confirm(`Delete this ${isDrawing ? 'drawing' : 'file'} record${recordIds.length === 1 ? '' : 's'}?`)) return;
          deleteBtn.disabled = true;
          try {
            const results = await Promise.all(recordIds.map((id) => {
              const path = isDrawing ? `/drawings/${encodeURIComponent(id)}` : `/drawings/site-documents/${encodeURIComponent(id)}`;
              return api(path, { method: 'DELETE' });
            }));
            await loadAllFiles();
            const warning = results.find((result) => result?.cleanupWarning)?.cleanupWarning;
            if (warning) showToast(warning, 'error');
            else showToast('File record deleted', 'success');
          } catch (err) {
            await loadAllFiles();
            showToast(err.message || 'Could not delete file', 'error');
          }
          return;
        }
        if (event.target.closest('.af-file-open')) return;
        const catRow = event.target.closest('[data-af-toggle-cat]');
        if (catRow) {
          const key = catRow.dataset.afToggleCat || '';
          if (allFilesExpandedCats.has(key)) allFilesExpandedCats.delete(key);
          else allFilesExpandedCats.add(key);
          renderAllFiles();
          return;
        }
        const siteRow = event.target.closest('[data-af-toggle-site]');
        if (siteRow) {
          const name = siteRow.dataset.afToggleSite || '';
          if (allFilesExpandedSites.has(name)) allFilesExpandedSites.delete(name);
          else allFilesExpandedSites.add(name);
          renderAllFiles();
        }
      });
    }

    const allFilesSearch = document.getElementById('allFilesSearch');
    if (allFilesSearch && allFilesSearch.dataset.tfBound !== '1') {
      allFilesSearch.dataset.tfBound = '1';
      allFilesSearch.addEventListener('input', renderAllFiles);
      document.getElementById('drwFilterProject')?.addEventListener('change', renderAllFiles);
      document.getElementById('allFilesTypeFilter')?.addEventListener('change', renderAllFiles);
    }

    // ═══════════════════════════════════════════════════════════════════
    // ─── DAILY REPORT MODULE ──────────────────────────────────────────
    // ═══════════════════════════════════════════════════════════════════

    let _drptMode = 'single'; // 'single' | 'range'

    function loadDailyReport() {
      const dateInput = document.getElementById('drptDate');
      const fromInput = document.getElementById('drptFromDate');
      const toInput = document.getElementById('drptToDate');
      const genBtn = document.getElementById('drptGenBtn');
      const dlBtn = document.getElementById('drptDownloadBtn');
      const modeSingle = document.getElementById('drptModeSingle');
      const modeRange = document.getElementById('drptModeRange');
      const singleWrap = document.getElementById('drptSingleWrap');
      const rangeWrap = document.getElementById('drptRangeWrap');

      // Default: yesterday
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const yStr = yesterday.toISOString().slice(0, 10);
      if (dateInput && !dateInput._drptInit) {
        dateInput.value = yStr;
        dateInput._drptInit = true;
      }
      if (fromInput && !fromInput._drptInit) {
        fromInput.value = yStr;
        toInput.value = new Date().toISOString().slice(0, 10);
        fromInput._drptInit = true;
      }

      // Mode toggle
      if (modeSingle && !modeSingle._drptBound) {
        modeSingle._drptBound = true;
        modeSingle.addEventListener('click', () => {
          _drptMode = 'single';
          modeSingle.classList.add('active');
          modeRange.classList.remove('active');
          singleWrap.style.display = 'flex';
          rangeWrap.style.display = 'none';
        });
        modeRange.addEventListener('click', () => {
          _drptMode = 'range';
          modeRange.classList.add('active');
          modeSingle.classList.remove('active');
          singleWrap.style.display = 'none';
          rangeWrap.style.display = 'flex';
        });
      }

      // Generate on button click
      if (genBtn && !genBtn._drptBound) {
        genBtn._drptBound = true;
        genBtn.addEventListener('click', () => generateDailyReport());
        if (dateInput) dateInput.addEventListener('change', () => generateDailyReport());
        // Auto-generate on first load
        generateDailyReport();
      }

      if (dlBtn && !dlBtn._drptBound) {
        dlBtn._drptBound = true;
        dlBtn.addEventListener('click', () => downloadDailyReportPdf());
      }
    }

    async function generateDailyReport() {
      const dateInput = document.getElementById('drptDate');
      const fromInput = document.getElementById('drptFromDate');
      const toInput = document.getElementById('drptToDate');
      const body = document.getElementById('drptBody');
      const subtitle = document.getElementById('drptSubtitle');
      const dlBtn = document.getElementById('drptDownloadBtn');

      let reportDateStr, rangeLabel;

      if (_drptMode === 'range') {
        const fromStr = fromInput?.value;
        const toStr = toInput?.value;
        if (!fromStr || !toStr) return;
        const fmtD = (s) => new Date(s).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
        rangeLabel = `${fmtD(fromStr)} – ${fmtD(toStr)}`;
        if (subtitle) subtitle.textContent = `Report: ${rangeLabel}`;
        reportDateStr = null; // signal range mode
        body.innerHTML = `<div class="empty-state">Generating report…</div>`;
        await _generateDailyReportForRange(fromStr, toStr, body, dlBtn, subtitle, rangeLabel);
        return;
      }

      reportDateStr = dateInput?.value;
      if (!reportDateStr) return;

      const d = new Date(reportDateStr);
      const label = d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', weekday: 'long' });
      if (subtitle) subtitle.textContent = `Report for ${label}`;

      body.innerHTML = `<div class="empty-state">Generating report…</div>`;

      try {
        const allTasks = await api('/tasks/all');
        const rDate = new Date(reportDateStr); rDate.setHours(0, 0, 0, 0);
        const prevDate = new Date(rDate); prevDate.setDate(prevDate.getDate() - 1);

        const allForDay = classifyDailyReportTasks(allTasks, rDate);

        body.innerHTML = '';

        // ── PMS-style header (matching image format) ──
        const periodLabel = `${d.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' })}`;
        const pmsHtml = `
          <div class="drpt-pms-header">
            <div class="drpt-pms-smile">☺</div>
            <div class="drpt-pms-title">PMS (${periodLabel})</div>
          </div>`;
        body.insertAdjacentHTML('beforeend', pmsHtml);

        if (allForDay.length) {
          body.insertAdjacentHTML('beforeend', `<div class="drpt-section-title" style="margin-top:20px">📋 Task Status Summary</div>`);
          const tbl = buildDrptPmsTable(allForDay, prevDate);
          body.appendChild(tbl);
        } else {
          body.insertAdjacentHTML('beforeend', `<div class="empty-state">No overdue, pending, or done-today tasks for this date</div>`);
        }

        if (dlBtn) dlBtn.style.display = '';
      } catch (err) {
        body.innerHTML = `<div class="empty-state">Failed to generate report: ${escapeHtml(err.message)}</div>`;
      }
    }

    function startOfLocalDay(d) {
      const x = new Date(d);
      x.setHours(0, 0, 0, 0);
      return x;
    }

    function taskVerifiedDay(t) {
      const iso = t.verified_at || t.first_verified_at;
      if (!iso) return null;
      const d = parseLocalDate(iso);
      if (!d || Number.isNaN(d.getTime())) return null;
      return startOfLocalDay(d);
    }

    function isReportVerified(t) {
      return String(t?.verification_status || '').trim().toLowerCase() === 'verified'
        || (!!taskVerifiedDay(t) && String(t?.status || '').trim().toLowerCase() === 'completed');
    }

    // Daily report rows: overdue + pending (incl. under-verification) + verified today.
    // Yesterday-or-earlier verified tasks are omitted. Future-due and Rejected omitted.
    function classifyDailyReportTasks(allTasks, reportDate) {
      const rDate = startOfLocalDay(reportDate);
      const overdue = [];
      const pending = [];
      const doneToday = [];

      (allTasks || []).forEach((t) => {
        if (isRejectedTask(t)) return;
        if (String(t?.verification_status || '').trim().toLowerCase() === 'verification rejected') return;

        const verified = isReportVerified(t);
        const doneDay = taskVerifiedDay(t);

        if (verified) {
          if (doneDay && doneDay.getTime() === rDate.getTime()) {
            doneToday.push({ ...t, _reportTargetDate: activePlanDate(t), _section: 'done', _daysLate: 0 });
          }
          return;
        }

        // Prefer the effective due date used by task views; older/unaccepted
        // tasks fall back to their planned date.
        const reportTargetDate = employeeDueDate(t) || activePlanDate(t);
        const targetD = reportTargetDate ? parseLocalDate(reportTargetDate) : null;
        if (!targetD || Number.isNaN(targetD.getTime())) return;
        targetD.setHours(0, 0, 0, 0);
        if (targetD > rDate) return;

        const daysLate = Math.floor((rDate - targetD) / 86400000);
        const row = { ...t, _reportTargetDate: reportTargetDate, _daysLate: Math.max(0, daysLate), _section: daysLate > 0 ? 'overdue' : 'pending' };
        if (daysLate > 0) overdue.push(row);
        else pending.push(row);
      });

      overdue.sort((a, b) => b._daysLate - a._daysLate);
      return [...overdue, ...pending, ...doneToday];
    }

    // Builds the PMS-style main table with task type and assignment details.
    function buildDrptPmsTable(tasks, prevDate) {
      const wrap = document.createElement('div');
      wrap.className = 'table-wrap drpt-pms-wrap';
      const tbl = document.createElement('table');
      tbl.className = 'data-table drpt-table drpt-pms-table';
      const prevLabel = prevDate ? fmtDateOnly(prevDate) : '—';

      tbl.innerHTML = `<thead><tr>
        <th class="col-sr">Sr.no</th>
        <th>Prev. date</th>
        <th>Target date</th>
        <th>Task Type</th>
        <th>Task</th>
        <th>Assigned By</th>
        <th>Assignee</th>
        <th>Delay</th>
        <th>Remarks</th>
      </tr></thead>`;

      const tbody = document.createElement('tbody');
      tasks.forEach((t, i) => {
        const tr = document.createElement('tr');
        const isDone = t._section === 'done';
        const daysLate = t._daysLate ?? 0;

        let delayHtml;
        if (isDone) delayHtml = `<span class="drpt-done-badge">DONE</span>`;
        else if (daysLate > 0) delayHtml = `<span class="drpt-overdue-badge">${daysLate} Days</span>`;
        else delayHtml = `<span class="drpt-pending-badge">Today</span>`;

        tr.innerHTML = `
          <td><span class="sr-number">${i + 1}</span></td>
          <td style="white-space:nowrap;font-size:0.82rem">${escapeHtml(prevLabel)}</td>
          <td style="white-space:nowrap;font-size:0.82rem">${t._reportTargetDate ? fmtDateOnly(t._reportTargetDate) : '—'}</td>
          <td style="font-size:0.82rem">${escapeHtml(t.task_type?.name ?? '—')}</td>
          <td class="drpt-task-cell">
            <div style="font-size:0.8rem;font-weight:700;color:var(--indigo,#4f46e5);text-transform:uppercase">${escapeHtml(t.project?.name ?? '')}</div>
            <div style="font-size:0.82rem">${escapeHtml(t.description)}</div>
          </td>
          <td style="font-size:0.82rem">${escapeHtml(t.assigned_by_user?.full_name ?? '—')}</td>
          <td style="font-weight:600;font-size:0.82rem">${escapeHtml(t.assigned_to_user?.full_name ?? '—')}</td>
          <td>${delayHtml}</td>
          <td></td>
        `;
        const remarksCell = tr.children[8];
        remarksCell.innerHTML = `<input type="text" value="" placeholder="Add remark…" class="drpt-remark-input" />`;
        tbody.appendChild(tr);
      });
      tbl.appendChild(tbody);
      wrap.appendChild(tbl);
      return wrap;
    }

    // Date-range report: one table per calendar day using the same overdue / pending / done-today rules
    async function _generateDailyReportForRange(fromStr, toStr, body, dlBtn, subtitle, rangeLabel) {
      try {
        const allTasks = await api('/tasks/all');
        const from = startOfLocalDay(parseLocalDate(fromStr));
        const to = startOfLocalDay(parseLocalDate(toStr));

        body.innerHTML = '';
        body.insertAdjacentHTML('beforeend', `
          <div class="drpt-pms-header">
            <div class="drpt-pms-smile">☺</div>
            <div class="drpt-pms-title">PMS (${rangeLabel})</div>
          </div>`);

        let anyRows = false;
        for (let cursor = new Date(from); cursor <= to; cursor.setDate(cursor.getDate() + 1)) {
          const day = startOfLocalDay(cursor);
          const rows = classifyDailyReportTasks(allTasks, day);
          if (!rows.length) continue;
          anyRows = true;
          const dayLabel = day.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', weekday: 'long' });
          const prevDate = new Date(day); prevDate.setDate(prevDate.getDate() - 1);
          body.insertAdjacentHTML('beforeend', `<div class="drpt-section-title" style="margin-top:28px">📅 ${dayLabel}</div>`);
          body.appendChild(buildDrptPmsTable(rows, prevDate));
        }

        if (!anyRows) {
          body.insertAdjacentHTML('beforeend', `<div class="empty-state">No overdue, pending, or done-today tasks for this date range</div>`);
          if (dlBtn) dlBtn.style.display = 'none';
          return;
        }

        if (dlBtn) dlBtn.style.display = '';
      } catch (err) {
        body.innerHTML = `<div class="empty-state">Failed: ${escapeHtml(err.message)}</div>`;
      }
    }

    function buildDrptTable(headers, rows, editableRemarks) {
      const wrap = document.createElement('div');
      wrap.className = 'table-wrap';

      const colCount = headers.length;
      const tbl = document.createElement('table');
      tbl.className = 'data-table drpt-table';

      // Head
      const thead = document.createElement('thead');
      thead.innerHTML = `<tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr>`;
      tbl.appendChild(thead);

      // Body
      const tbody = document.createElement('tbody');
      if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="${colCount}" class="empty-state">No tasks</td></tr>`;
      } else {
        rows.forEach(row => {
          const tr = document.createElement('tr');
          const vals = Object.values(row);
          vals.forEach((val, idx) => {
            const td = document.createElement('td');
            // Last column + editableRemarks → make it an input
            if (editableRemarks && idx === vals.length - 1) {
              const inp = document.createElement('input');
              inp.type = 'text';
              inp.value = val || '';
              inp.placeholder = 'Add remark…';
              inp.className = 'drpt-remark-input';
              td.appendChild(inp);
            } else {
              td.innerHTML = String(val ?? '—');
            }
            tr.appendChild(td);
          });
          tbody.appendChild(tr);
        });
      }
      tbl.appendChild(tbody);
      wrap.appendChild(tbl);
      return wrap;
    }

    function downloadDailyReportPdf() {
      const dateInput = document.getElementById('drptDate');
      const reportDate = dateInput?.value || 'report';
      const body = document.getElementById('drptBody');
      const subtitle = document.getElementById('drptSubtitle');

      const win = window.open('', '_blank');
      win.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
          <title>Daily Report – ${reportDate}</title>
          <style>
            body { font-family: Arial, sans-serif; font-size: 12px; color: #111; margin: 20px; }
            h1 { font-size: 18px; text-align: center; margin-bottom: 4px; }
            .sub { text-align:center; color:#555; margin-bottom: 20px; font-size:12px; }
            .drpt-summary-row { display:flex; gap:16px; margin-bottom:20px; }
            .drpt-stat-card { border:1px solid #ddd; border-radius:8px; padding:12px 20px; text-align:center; flex:1; }
            .drpt-stat-num { font-size:28px; font-weight:700; }
            .drpt-stat-done { border-color:#10b981; color:#10b981; }
            .drpt-stat-pending { border-color:#f59e0b; color:#f59e0b; }
            .drpt-stat-overdue { border-color:#ef4444; color:#ef4444; }
            .drpt-stat-verify { border-color:#6d28d9; color:#6d28d9; }
            .drpt-stat-label { font-size:11px; color:#555; margin-top:4px; }
            .drpt-section-title { font-weight:700; font-size:13px; text-transform:uppercase;
              letter-spacing:.05em; margin:20px 0 8px; padding-bottom:4px;
              border-bottom:2px solid #6d28d9; color:#6d28d9; }
            table { width:100%; border-collapse:collapse; margin-bottom:16px; }
            th { background:#1e1b4b; color:#fff; padding:7px 10px; text-align:left; font-size:11px; }
            td { padding:6px 10px; border-bottom:1px solid #e5e7eb; font-size:11px; vertical-align:top; }
            tr:nth-child(even) td { background:#f9fafb; }
            .drpt-overdue-badge { background:#fef2f2; color:#dc2626; font-weight:700;
              padding:2px 8px; border-radius:6px; font-size:10px; }
            input.drpt-remark-input { border:none; background:transparent; width:100%; font-size:11px; }
            @media print { body { margin:10px; } }
          </style>
        </head>
        <body>
          <h1>📋 DIP Projects — Daily Report</h1>
          <p class="sub">${subtitle?.textContent || reportDate}</p>
          ${body.innerHTML.replace(/class="drpt-remark-input"/g, 'style="border:none;width:100%;font-size:11px"')}
          <script>window.onload = () => { window.print(); }<\/script>
        </body>
        </html>
      `);
      win.document.close();
    }

    // ─── MIS Report (admin, week-wise) ────────────────────────────────────────────
    let _misLastData = null;
    let _misReq = 0;

    function misPill(n, kind, icon = '') {
      return `<span class="mis-pill ${kind}">${icon ? `${icon} ` : ''}${n}</span>`;
    }

    function misPctCell(pct) {
      // 0 = all done (good). Higher = more still open.
      const color = pct <= 0 ? '#16a34a' : pct <= 33.33 ? '#d97706' : '#dc2626';
      const w = Math.max(0, Math.min(100, pct));
      const text = formatMisPct(pct);
      return `
        <div class="mis-pct-wrap">
          <strong style="color:${color}">${text}%</strong>
          <div class="mis-pct-bar"><div class="mis-pct-fill" style="width:${w}%;background:${color}"></div></div>
        </div>`;
    }

    function formatMisPct(pct) {
      const n = Number(pct) || 0;
      if (n === 0) return '0';
      // Up to 2 decimals (33.33, 44.7)
      const rounded = Math.round(n * 100) / 100;
      return String(rounded);
    }

    function misEmployeeRow(e, isTotal = false, taskType = 'all') {
      let splitHtml = '';
      if (!isTotal) {
        if (taskType === 'normal') {
          splitHtml = `<div class="mis-split">Delegated ${e.regular_total || 0}</div>`;
        } else if (taskType === 'recurring') {
          splitHtml = `<div class="mis-split">Recurring ${e.recurring_total || 0}</div>`;
        } else {
          splitHtml = `<div class="mis-split">Delegated ${e.regular_total || 0} · Recurring ${e.recurring_total || 0}</div>`;
        }
      }
      const nameHtml = isTotal
        ? `<strong>Grand Total (${e.employee_count || 0} employees)</strong>`
        : `<div class="mis-emp-name">${escapeHtml(e.name)}</div>
          <div class="mis-emp-meta">${escapeHtml(e.username || '')}${e.department ? ` · ${escapeHtml(e.department)}` : ''}</div>
          ${splitHtml}`;
      return `
        <tr class="${isTotal ? 'mis-total-row' : ''}">
          <td>${nameHtml}</td>
          <td>${misPill(e.total || 0, 'total')}</td>
          <td>${misPill(e.done || 0, 'done', '✓')}</td>
          <td>${misPill(e.on_time || 0, 'ontime')}<div class="mis-emp-meta">${e.on_time_pct || 0}%</div></td>
          <td>${misPill(e.delayed_done || 0, 'delayed-done')}</td>
          <td>${misPill(e.delayed || e.delayed_not_done || 0, 'delayed')}</td>
          <td>${misPill(e.pending || 0, 'pending', '⏳')}</td>
          <td>${misPill(e.na || 0, 'na')}</td>
          <td>${misPctCell(e.completion_pct || 0)}</td>
        </tr>`;
    }

    function renderMisWeekCard(w, taskType = 'all') {
      const hint = w.spans_prev_month
        ? ' · includes previous month'
        : w.spans_next_month
          ? ' · includes next month'
          : '';
      let rowsHtml = '';
      if (!w.employees?.length) {
        rowsHtml = `<tr><td colspan="9" class="empty-state">No tasks due this week</td></tr>`;
      } else {
        rowsHtml = w.employees.map((e) => misEmployeeRow(e, false, taskType)).join('');
        rowsHtml += misEmployeeRow({ ...w.totals, employee_count: w.employee_count }, true, taskType);
      }
      return `
        <div class="mis-week-card" data-week="${w.week}">
          <div class="mis-week-head">
            <h3>${escapeHtml(w.label)}${hint ? `<span class="mis-week-meta">${hint}</span>` : ''}</h3>
            <div class="mis-week-meta">${w.employee_count} employees · ${w.totals?.total || 0} tasks · Open ${formatMisPct(w.totals?.completion_pct || 0)}%</div>
          </div>
          <div class="table-scroll">
            <table class="data-table mis-table" style="min-width:960px">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Total</th>
                  <th>Done</th>
                  <th>On-time</th>
                  <th>Delayed done</th>
                  <th>Delayed</th>
                  <th>Pending</th>
                  <th>N/A</th>
                  <th>Open % (0=all done)</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        </div>`;
    }

    function downloadMisCsv(data) {
      if (!data?.weeks?.length) {
        showToast('Nothing to export', 'error');
        return;
      }
      const headers = [
        'Week', 'From', 'To', 'Employee', 'Username', 'Department',
        'Total', 'Done', 'OnTime', 'DelayedDone', 'Delayed', 'Pending', 'NA',
        'CompletionPct', 'Regular', 'Recurring',
      ];
      const lines = [headers.join(',')];
      data.weeks.forEach((w) => {
        (w.employees || []).forEach((e) => {
          const cells = [
            w.week, w.from, w.to,
            `"${(e.name || '').replace(/"/g, '""')}"`,
            e.username || '',
            `"${(e.department || '').replace(/"/g, '""')}"`,
            e.total, e.done, e.on_time, e.delayed_done || 0,
            e.delayed || e.delayed_not_done || 0, e.pending, e.na,
            e.completion_pct, e.regular_total || 0, e.recurring_total || 0,
          ];
          lines.push(cells.join(','));
        });
      });
      const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `MIS-${data.year}-${String(data.month).padStart(2, '0')}-${data.filters?.task_type || 'all'}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('CSV downloaded ✅', 'success');
    }

    async function loadMisReport() {
      const body = document.getElementById('misReportBody');
      const monthEl = document.getElementById('misMonth');
      const weekEl = document.getElementById('misWeek');
      const deptEl = document.getElementById('misDept');
      const sortEl = document.getElementById('misSort');
      const typeEl = document.getElementById('misTaskType');
      const genBtn = document.getElementById('misGenBtn');
      const csvBtn = document.getElementById('misCsvBtn');
      if (!body || !monthEl) return;

      const now = new Date();
      if (!monthEl.value) {
        monthEl.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      }

      async function run() {
        const reqId = ++_misReq;
        body.innerHTML = '<div class="empty-state">Building MIS report…</div>';
        try {
          const [y, m] = monthEl.value.split('-').map(Number);
          const taskType = typeEl?.value || 'all';
          const week = weekEl?.value || '';
          const dept = deptEl?.value || '';
          const sort = sortEl?.value || 'name';
          const qs = new URLSearchParams({ year: String(y), month: String(m), task_type: taskType });
          if (week) qs.set('week', week);
          if (dept) qs.set('department', dept);
          if (sort) qs.set('sort', sort);

          const data = await api(`/mis-report?${qs}`);
          if (reqId !== _misReq) return;
          _misLastData = data;
          const activeType = data.filters?.task_type || taskType;

          // Week options. Keep the week the user picked for this request.
          if (weekEl) {
            weekEl.innerHTML = '<option value="">All weeks</option>';
            (data.week_options || data.weeks || []).forEach((w) => {
              const opt = document.createElement('option');
              opt.value = String(w.week);
              opt.textContent = w.label + (w.spans_prev_month ? ' *' : '');
              weekEl.appendChild(opt);
            });
            if ([...weekEl.options].some((o) => o.value === week)) weekEl.value = week;
          }

          // Department options. Keep the department picked for this request.
          if (deptEl) {
            deptEl.innerHTML = '<option value="">All departments</option>';
            (data.departments || []).forEach((d) => {
              const opt = document.createElement('option');
              opt.value = d;
              opt.textContent = d;
              deptEl.appendChild(opt);
            });
            if ([...deptEl.options].some((o) => o.value === dept)) deptEl.value = dept;
          }

          if (!data.weeks?.length) {
            body.innerHTML = `<div class="empty-state">No weeks / tasks for this selection</div>`;
            return;
          }

          const typeLabel =
            activeType === 'normal'
              ? 'Normal / Delegated only'
              : activeType === 'recurring'
                ? 'Recurring only'
                : 'All tasks';

          const tabs = `
            <div class="mis-week-tabs" id="misWeekTabs">
              <button type="button" class="mis-week-tab" data-week="">All weeks</button>
              ${(data.week_options || data.weeks).map((w) => `
                <button type="button" class="mis-week-tab ${String(weekEl?.value) === String(w.week) ? 'active' : ''}" data-week="${w.week}">
                  W${w.week}${w.spans_prev_month ? '<span class="mis-week-hint">+prev</span>' : ''}
                </button>`).join('')}
            </div>`;

          body.innerHTML =
            `<div class="mis-filter-chip">Showing: <strong>${escapeHtml(typeLabel)}</strong></div>` +
            tabs +
            data.weeks.map((w) => renderMisWeekCard(w, activeType)).join('');

          body.querySelectorAll('#misWeekTabs .mis-week-tab').forEach((btn) => {
            btn.addEventListener('click', () => {
              if (weekEl) weekEl.value = btn.dataset.week || '';
              run();
            });
          });
          // Sync active tab with current week filter
          body.querySelectorAll('#misWeekTabs .mis-week-tab').forEach((btn) => {
            btn.classList.toggle('active', (btn.dataset.week || '') === (weekEl?.value || ''));
          });
        } catch (err) {
          body.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
          showToast(err.message, 'error');
        }
      }

      if (!monthEl._misBound) {
        monthEl._misBound = true;
        genBtn?.addEventListener('click', run);
        csvBtn?.addEventListener('click', () => downloadMisCsv(_misLastData));
        monthEl.addEventListener('change', () => {
          if (weekEl) weekEl.value = '';
          run();
        });
        weekEl?.addEventListener('change', run);
        deptEl?.addEventListener('change', run);
        sortEl?.addEventListener('change', run);
        typeEl?.addEventListener('change', run);
      }
      run();
    }

    function fmtHrs(h) {
      if (h == null || h === '') return '—';
      const n = Number(h);
      if (Number.isNaN(n)) return '—';
      const sign = n < 0 ? '-' : '';
      const abs = Math.abs(n);
      // Office-hours display: 8h work day (not 24h clock)
      if (abs > 0 && abs < 1 / 60) return `${sign}<1m`;
      if (abs < 1) {
        const mins = Math.max(1, Math.round(abs * 60));
        return `${sign}${mins}m`;
      }
      const workDay = 8;
      const d = Math.floor(abs / workDay);
      const rem = Math.round((abs - d * workDay) * 10) / 10;
      if (d >= 1) return rem ? `${sign}${d}d ${rem}h` : `${sign}${d}d`;
      return `${sign}${Math.round(abs * 10) / 10}h`;
    }

    function fmtDays(d) {
      if (d == null || d === '') return '—';
      const n = Number(d);
      if (Number.isNaN(n)) return '—';
      if (n === 0) return 'same day';
      if (n === 1) return '1 day';
      return `${n} days`;
    }

    function fmtWvdDateTime(iso) {
      if (!iso) return '—';
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return '—';
      const mon = d.toLocaleString('en-GB', { month: 'short' });
      const day = String(d.getDate()).padStart(2, '0');
      const yyyy = d.getFullYear();
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      return `${day} ${mon} ${yyyy}, ${hh}:${mm}`;
    }

    function fmtWvdDate(iso) {
      if (!iso) return '—';
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return '—';
      const mon = d.toLocaleString('en-GB', { month: 'short' });
      const day = String(d.getDate()).padStart(2, '0');
      const yyyy = d.getFullYear();
      return `${day} ${mon} ${yyyy}`;
    }

    let _tdLastData = null;
    let _tdDash = null;
    let _tdMeta = null;

    function downloadTimeCsv(data) {
      const dash = data?.dashboard;
      if (!dash?.completion_time?.rows?.length && !dash?.by_employee?.length) {
        return showToast('Nothing to export yet', 'error');
      }
      const head = ['SR', 'Employee', 'Project', 'Task description', 'Task type', 'Assigned', 'Submitted', 'Office hours', 'Verifier', 'Start verification', 'Verified', 'Verify office hours'];
      const lines = [head.join(',')];
      const bySr = {};
      (dash.completion_time?.rows || []).forEach((r) => { bySr[r.sr] = { ...r }; });
      (dash.verify_turnaround?.rows || []).forEach((r) => {
        bySr[r.sr] = {
          ...(bySr[r.sr] || {}),
          verifier: r.verifier,
          started_at: r.started_at || r.accepted_at,
          verified_at: r.verified_at,
          verify_hours: r.hours,
          days: r.days,
          description: r.description || bySr[r.sr]?.description,
        };
      });
      Object.values(bySr).forEach((r) => {
        lines.push([
          r.sr ?? '', r.employee || '', r.project || '', r.description || '', r.task_type || '',
          r.assigned_at || '', r.submitted_at || '', r.hours ?? '',
          r.verifier || '', r.started_at || '', r.verified_at || '', r.verify_hours ?? r.days ?? '',
        ].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','));
      });
      const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `work-verification-${(data.from || '').slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
    }

    function pdfCell(v) {
      const s = String(v ?? '').replace(/\s+/g, ' ').trim();
      return s || '—';
    }

    /** Project-wise lines for one employee, worded like the Work By Employee card. */
    function pdfProjectLines(e) {
      const personal = e.is_verifier ? 'Personal: ' : '';
      return (e.projects || [])
        .filter((p) => p.count || p.verified)
        .map((p) => {
          const parts = [];
          if (p.count) parts.push(`${personal}${p.count} ${p.count === 1 ? 'task' : 'tasks'} (${fmtWorkedHours(p.hours)})`);
          if (p.verified) parts.push(`Verified: ${p.verified} ${p.verified === 1 ? 'task' : 'tasks'} (${fmtWorkedHours(p.verify_hours)})`);
          return `${p.name}: ${parts.join(' · ')}`;
        })
        .join('\n') || '—';
    }

    function downloadReportPdf({ title, subtitle, sections, allowRowBreaks = false }) {
      const win = window.open('', '_blank');
      if (!win) return showToast('Allow pop-ups so the print box can open', 'error');
      const tables = (sections || []).filter((sec) => sec.head?.length).map((sec) => {
        const head = sec.head.map((h) => `<th>${escapeHtml(h)}</th>`).join('');
        const rows = sec.body?.length ? sec.body : [sec.head.map(() => '')];
        const body = rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('');
        return `<h2>${escapeHtml(sec.heading || '')}</h2><table${allowRowBreaks ? ' class="allow-row-breaks"' : ''}><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
      }).join('');
      win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
        <style>
          @page { size: A3 landscape; margin: 8mm; }
          html, body { margin: 0; padding: 0; background: #fff; color: #111; font-family: Arial, Helvetica, sans-serif; }
          h1 { text-align: center; font-size: 18pt; margin: 0 0 4px; }
          .sub { text-align: center; font-size: 11pt; color: #444; margin: 0 0 12px; }
          h2 { font-size: 12pt; margin: 12px 0 6px; break-after: avoid; page-break-after: avoid; }
          table { width: 100%; border-collapse: collapse; table-layout: fixed; }
          th, td { border: 1px solid #d1d5db; padding: 4px 5px; vertical-align: top; font-size: 10pt; line-height: 1.25; word-wrap: break-word; overflow-wrap: anywhere; white-space: pre-line; }
          th { background: #1f2937; color: #fff; font-weight: 700; }
          tr:nth-child(even) td { background: #f7f3ec; }
          thead { display: table-header-group; }
          tr { break-inside: avoid; page-break-inside: avoid; }
          table.allow-row-breaks { break-before: auto; page-break-before: auto; break-inside: auto; page-break-inside: auto; }
          table.allow-row-breaks tbody,
          table.allow-row-breaks tbody tr,
          table.allow-row-breaks tbody td { break-inside: auto !important; page-break-inside: auto !important; }
          table.allow-row-breaks tbody td { overflow-wrap: anywhere; orphans: 2; widows: 2; }
        </style></head><body>
        <h1>${escapeHtml(title)}</h1>
        <p class="sub">${escapeHtml(subtitle || '')}</p>
        ${tables}
        <script>
          window.addEventListener('load', function () {
            var ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
            ready.then(function () {
              requestAnimationFrame(function () {
                requestAnimationFrame(function () {
                  window.focus();
                  window.print();
                });
              });
            });
          });
        <\/script>
        </body></html>`);
      win.document.close();
    }

    function printWorkDashboardPdf() {
      const dash = _tdDash;
      if (!dash) return showToast('Generate the dashboard first', 'error');
      const s = dash.summary || {};
      const fromTo = `${String(_tdMeta?.from || '').slice(0, 10)} → ${String(_tdMeta?.to || '').slice(0, 10)}`;
      const pem = dash.project_employee_matrix || { employees: [], projects: [] };
      const pvm = dash.project_verifier_matrix || { verifiers: [], projects: [] };
      const ct = dash.completion_time || {};
      const vt = dash.verify_turnaround || {};
      const pemHead = ['Project', ...(pem.employees || []), 'Total'];
      const pvmHead = ['Project', ...(pvm.verifiers || []), 'Total'];
      downloadReportPdf({
        title: 'Work & Verification Dashboard',
        subtitle: `${fromTo} · ${s.total_tasks || 0} tasks · ${s.employees || 0} employees · ${s.verified || 0} verified · ${s.pending_verify || 0} pending · ${s.corrections_sent || 0} corrections`,
        filename: `work-verification-${String(_tdMeta?.from || '').slice(0, 10)}.pdf`,
        sections: [
          {
            heading: '1. Work by employee',
            head: ['Employee', 'Total', 'Verified', 'Pending', 'Projects'],
            body: (dash.by_employee || []).map((e) => [
              pdfCell(e.name),
              pdfCell(e.total),
              pdfCell(e.verified),
              pdfCell(e.pending),
              pdfProjectLines(e),
            ]),
          },
          {
            heading: '2. Project x employee',
            head: pemHead,
            body: (pem.projects || []).map((p) => [
              pdfCell(p.name),
              ...(pem.employees || []).map((e) => pdfCell(p.counts?.[e] || 0)),
              pdfCell(p.total),
            ]),
          },
          {
            heading: '3. Project x verifier',
            head: pvmHead,
            body: (pvm.projects || []).map((p) => [
              pdfCell(p.name),
              ...(pvm.verifiers || []).map((v) => pdfCell(p.counts?.[v] || 0)),
              pdfCell(p.total),
            ]),
          },
          {
            heading: '3b. Verifier summary',
            head: ['Verifier', 'Total', 'Verified', 'Correction sent', 'Correction ack', 'Pending'],
            body: (dash.verifier_summary || []).map((v) => [
              pdfCell(v.name), pdfCell(v.total), pdfCell(v.verified),
              pdfCell(v.correction_sent), pdfCell(v.correction_ack), pdfCell(v.pending),
            ]),
          },
          {
            heading: '4. Correction log',
            head: ['Employee', 'Project', 'SR', 'Status'],
            body: (dash.correction_log?.items || []).map((i) => [
              pdfCell(i.employee), pdfCell(i.project), pdfCell(i.sr), pdfCell(i.status),
            ]),
          },
          {
            heading: '4b. Updation log',
            head: ['Employee', 'Round', 'SR', 'Project', 'Task description', 'Requested', 'Requested by', 'Updation note', 'Extra work', 'Status'],
            body: (dash.updation_log?.items || []).map((i) => [
              pdfCell(i.employee), pdfCell(i.round), pdfCell(i.sr), pdfCell(i.project),
              pdfCell(i.description), pdfCell(fmtWvdDateTime(i.requested_at)), pdfCell(i.requested_by),
              pdfCell(i.note || '—'), pdfCell(i.extra_work_hours ? `${i.extra_work_hours} h` : '—'),
              pdfCell(i.status),
            ]),
          },
          {
            heading: '5a. Task completion time',
            head: ['SR', 'Employee', 'Project', 'Task description', 'Task type', 'Assigned', 'Accepted', 'Submitted', 'Office hours'],
            body: (ct.rows || []).map((r) => [
              pdfCell(r.sr), pdfCell(r.employee), pdfCell(r.project), pdfCell(r.description),
              pdfCell(r.task_type), pdfCell(fmtWvdDateTime(r.assigned_at)),
              pdfCell(fmtWvdDateTime(r.accepted_at)),
              pdfCell(fmtWvdDateTime(r.submitted_at)), pdfCell(fmtHrs(r.hours)),
            ]),
          },
          {
            heading: '5b. Verification turnaround',
            head: ['SR', 'Submitted by', 'Verifier', 'Project', 'Task description', 'Start verification', 'Verified', 'Office hours'],
            body: (vt.rows || []).map((r) => [
              pdfCell(r.sr), pdfCell(r.employee), pdfCell(r.verifier), pdfCell(r.project),
              pdfCell(r.description), pdfCell(fmtWvdDateTime(r.started_at || r.accepted_at)),
              pdfCell(fmtWvdDateTime(r.verified_at)), pdfCell(fmtHrs(r.hours != null ? r.hours : r.days)),
            ]),
          },
        ],
      });
      showToast('Print box opened. All columns are on the page.', 'success');
    }

    /** Task-wise time popup for one employee on one project (from the Work By Employee card). */
    function showEmpProjectPopup(emp, proj) {
      const existing = document.getElementById('empProjPopup');
      if (existing) existing.remove();

      const done = proj.completed_tasks || [];
      const verified = proj.verified_tasks || [];
      const totalHrs = done.reduce((sum, t) => sum + (Number(t.hours) || 0), 0);


      const doneRows = done.map((t) => `<tr>
          <td>${escapeHtml(String(t.sr ?? '—'))}</td>
          <td class="epp-desc">${escapeHtml(t.description || '—')}</td>
          <td>${escapeHtml(t.task_type || '—')}</td>
          <td>${escapeHtml(fmtWvdDateTime(t.assigned_at))}</td>
          <td>${escapeHtml(fmtWvdDateTime(t.accepted_at))}</td>
          <td>${escapeHtml(fmtWvdDateTime(t.submitted_at))}</td>
          <td class="epp-time">${escapeHtml(fmtWorkedHours(t.hours))}</td>
        </tr>`).join('') || '<tr><td colspan="7" class="empty-state">No completed tasks</td></tr>';

      const verifiedSection = verified.length ? `
            <h4 class="epp-sec-title">Verified by ${escapeHtml(emp.name)} <small>time = start verification → verified (office hrs)</small></h4>
            <div class="epp-table-wrap"><table class="epp-table">
              <thead><tr><th>SR</th><th>Task</th><th>Submitted by</th><th>Type</th><th>Start verification</th><th>Verified</th><th>Time taken</th></tr></thead>
              <tbody>${verified.map((t) => `<tr>
                <td>${escapeHtml(String(t.sr ?? '—'))}</td>
                <td class="epp-desc">${escapeHtml(t.description || '—')}</td>
                <td>${escapeHtml(t.employee || '—')}</td>
                <td>${escapeHtml(t.task_type || '—')}</td>
                <td>${escapeHtml(fmtWvdDateTime(t.verify_started_at))}</td>
                <td>${escapeHtml(fmtWvdDateTime(t.verified_at))}</td>
                <td class="epp-time">${escapeHtml(fmtWorkedHours(t.verify_hours))}</td>
              </tr>`).join('')}</tbody>
            </table></div>` : '';

      const el = document.createElement('div');
      el.id = 'empProjPopup';
      el.className = 'dr-popup-backdrop';
      el.innerHTML = `
        <div class="dr-popup epp-popup" role="dialog" aria-modal="true" aria-label="Task-wise time">
          <div class="dr-popup-header">
            <h3>${escapeHtml(emp.name)} · ${escapeHtml(proj.name)}</h3>
            <button class="dr-popup-close" aria-label="Close">✕</button>
          </div>
          <div class="dr-popup-body">
            <div class="epp-summary">
              <span><strong>${done.length}</strong> ${done.length === 1 ? 'task' : 'tasks'} completed</span>
              <span>Total time <strong>${escapeHtml(fmtWorkedHours(totalHrs))}</strong> <small>(FMS hours)</small></span>
            </div>
            <h4 class="epp-sec-title">Completed tasks <small>time taken follows FMS employee work intervals</small></h4>
            <div class="epp-table-wrap"><table class="epp-table">
              <thead><tr><th>SR</th><th>Task</th><th>Type</th><th>Assigned</th><th>Accepted</th><th>Submitted</th><th>Time taken</th></tr></thead>
              <tbody>${doneRows}</tbody>
            </table></div>
            ${verifiedSection}
          </div>
        </div>`;

      const close = () => {
        el.remove();
        document.removeEventListener('keydown', onKey);
      };
      const onKey = (e) => { if (e.key === 'Escape') close(); };
      el.addEventListener('click', (e) => { if (e.target === el) close(); });
      el.querySelector('.dr-popup-close').addEventListener('click', close);
      document.addEventListener('keydown', onKey);
      document.body.appendChild(el);
    }

    function openEmpProjectPopupFromRow(row) {
      const emp = _tdDash?.by_employee?.[Number(row.dataset.empIdx)];
      const proj = emp?.projects?.[Number(row.dataset.projIdx)];
      if (!emp || !proj) {
        showToast('Could not find this project in the dashboard data — reload the dashboard', 'error');
        return;
      }
      showEmpProjectPopup(emp, proj, {
        empIdx: row.dataset.empIdx,
        projIdx: row.dataset.projIdx,
        rowCount: row.dataset.count,
        rowVerified: row.dataset.verified,
      });
    }

    function filterDashboardData(dash, allEmps) {
      const personId = document.getElementById('tdPerson')?.value || '';
      const dept = document.getElementById('tdDept')?.value || '';
      if (!personId && !dept) return dash;

      let allowNames = null;
      if (personId || dept) {
        allowNames = new Set(
          (allEmps || [])
            .filter((e) => {
              if (personId && String(e.id) !== String(personId)) return false;
              if (dept && String(e.department || e.portfolio?.department || '') !== dept) return false;
              return true;
            })
            .map((e) => e.name)
        );
      }
      if (!allowNames || !allowNames.size) {
        return {
          ...dash,
          summary: { ...dash.summary, total_tasks: 0, employees: 0, verified: 0, pending_verify: 0, corrections_sent: 0 },
          by_employee: [],
          project_employee_matrix: { employees: [], projects: [], employee_totals: {}, grand_total: 0 },
          correction_log: { by_employee: [], items: [] },
          updation_log: { total_requests: 0, open: 0, resubmitted: 0, by_employee: [], items: [] },
          completion_time: { matched: 0, avg_hrs: null, fastest_hrs: null, slowest_hrs: null, by_employee: [], rows: [] },
        };
      }

      const by_employee = (dash.by_employee || []).filter((e) => allowNames.has(e.name));
      const employees = by_employee.map((e) => e.name);
      const pem = dash.project_employee_matrix || { projects: [] };
      const projects = (pem.projects || [])
        .map((p) => {
          const counts = {};
          let total = 0;
          employees.forEach((e) => {
            counts[e] = p.counts?.[e] || 0;
            total += counts[e];
          });
          return { name: p.name, counts, total };
        })
        .filter((p) => p.total > 0);
      const employee_totals = Object.fromEntries(employees.map((e) => [e, by_employee.find((x) => x.name === e)?.total || 0]));
      const grand_total = by_employee.reduce((s, e) => s + e.total, 0);
      const correction_log = {
        by_employee: (dash.correction_log?.by_employee || []).filter((e) => allowNames.has(e.name)),
        items: (dash.correction_log?.items || []).filter((i) => allowNames.has(i.employee)),
      };
      const ulItems = (dash.updation_log?.items || []).filter((i) => allowNames.has(i.employee));
      const updation_log = {
        total_requests: ulItems.length,
        open: ulItems.filter((i) => i.status === 'Awaiting update').length,
        resubmitted: ulItems.filter((i) => i.status === 'Resubmitted').length,
        by_employee: (dash.updation_log?.by_employee || []).filter((e) => allowNames.has(e.name)),
        items: ulItems,
      };
      const completion_time = {
        ...dash.completion_time,
        rows: (dash.completion_time?.rows || []).filter((r) => allowNames.has(r.employee)),
        by_employee: (dash.completion_time?.by_employee || []).filter((e) => allowNames.has(e.name)),
      };
      completion_time.matched = completion_time.rows.length;
      const hrs = completion_time.rows.map((r) => r.hours).filter((h) => h != null);
      completion_time.avg_hrs = hrs.length ? Math.round((hrs.reduce((a, b) => a + b, 0) / hrs.length) * 10) / 10 : null;
      completion_time.fastest_hrs = hrs.length ? Math.min(...hrs) : null;
      completion_time.slowest_hrs = hrs.length ? Math.max(...hrs) : null;

      return {
        ...dash,
        summary: {
          ...dash.summary,
          total_tasks: grand_total,
          employees: employees.length,
          verified: by_employee.reduce((s, e) => s + (e.verified || 0), 0),
          pending_verify: by_employee.reduce((s, e) => s + (e.pending || 0), 0),
          corrections_sent: correction_log.items.length,
        },
        by_employee,
        project_employee_matrix: { employees, projects, employee_totals, grand_total },
        correction_log,
        updation_log,
        completion_time,
      };
    }

    function wvdPill(text, kind) {
      return `<span class="wvd-pill wvd-pill-${kind}">${escapeHtml(text)}</span>`;
    }

    function wvdMatrix(headers, rows, foot) {
      return `<div class="wvd-table-wrap"><table class="wvd-matrix">
        <thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>
        <tbody>${rows}</tbody>
        ${foot || ''}
      </table></div>`;
    }

    /** "2h 15m" from office hours, matching the Work By Employee card. */
    function fmtWorkedHours(h) {
      const minutes = Math.round((Number(h) || 0) * 60);
      return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
    }

    function renderWorkVerificationDashboard(dash, meta = {}) {
      const s = dash.summary || {};
      const srLabel = s.sr_from != null
        ? `Task SR No. ${s.sr_from}–${s.sr_to} · ${s.total_tasks} tasks · ${s.employees} employees · ${s.verification_submissions || 0} verification submissions`
        : `${s.total_tasks || 0} tasks · ${s.employees || 0} employees · ${s.verification_submissions || 0} verification submissions`;

      const fromTo = meta.from && meta.to
        ? `${escapeHtml(String(meta.from).slice(0, 10))} → ${escapeHtml(String(meta.to).slice(0, 10))}`
        : '';

      // 1 · Work by employee
      const empCols = (dash.by_employee || [])
        .map((e, empIdx) => ({ e, empIdx }))
        .filter(({ e }) => (e.projects || []).some((p) => p.count || p.verified))
        .map(({ e, empIdx }) => {
          const projects = (e.projects || []).map((p, projIdx) => {
            const lines = [];
            if (p.count) {
              const personalLabel = e.is_verifier ? 'Personal' : '';
              lines.push(`<strong>${personalLabel ? `${personalLabel}: ` : ''}${p.count} ${p.count === 1 ? 'task' : 'tasks'} (${escapeHtml(fmtWorkedHours(p.hours))})</strong>`);
            }
            if (p.verified) {
              lines.push(`<strong>Verified: ${p.verified} ${p.verified === 1 ? 'task' : 'tasks'} (${escapeHtml(fmtWorkedHours(p.verify_hours))})</strong>`);
            }
            if (!lines.length) return '';
            return `<div class="wvd-proj-row wvd-proj-clickable" role="button" tabindex="0" data-emp-idx="${empIdx}" data-proj-idx="${projIdx}" title="View task-wise time for ${escapeHtml(p.name)}"><span>${escapeHtml(p.name)}</span><div class="wvd-proj-vals">${lines.join('')}</div></div>`;
          }).join('');
          const cardTaskCount = (e.projects || []).reduce(
            (total, p) => total + (p.count || 0) + (p.verified || 0),
            0
          );
          return `<div class="wvd-emp-col">
          <div class="wvd-emp-head"><span>${escapeHtml((e.name || '').toUpperCase())}</span><em>(${cardTaskCount} tasks)</em></div>
          <div class="wvd-proj-list">${projects}</div>
        </div>`;
        }).join('') || '<div class="wvd-muted">No completed or verified task activity in this range</div>';

      // 2 · Project × Employee
      const pem = dash.project_employee_matrix || { employees: [], projects: [] };
      const pemHeads = ['PROJECT', ...(pem.employees || []).map((n) => n.toUpperCase()), 'TOTAL'];
      const pemRows = (pem.projects || []).map((p) => `<tr>
        <td>${escapeHtml(p.name)}</td>
        ${(pem.employees || []).map((e) => `<td>${p.counts?.[e] ? p.counts[e] : '–'}</td>`).join('')}
        <td><strong>${p.total || 0}</strong></td>
      </tr>`).join('');
      const pemFoot = `<tfoot><tr>
        <td>Employee Total</td>
        ${(pem.employees || []).map((e) => `<td>${pem.employee_totals?.[e] || 0}</td>`).join('')}
        <td><span class="wvd-grand">${pem.grand_total || 0}</span></td>
      </tr></tfoot>`;

      // 3 · Project × Verifier
      const pvm = dash.project_verifier_matrix || { verifiers: [], projects: [] };
      const pvmHeads = ['PROJECT', ...(pvm.verifiers || []).map((n) => n.toUpperCase()), 'TOTAL'];
      const pvmRows = (pvm.projects || []).map((p) => `<tr>
        <td>${escapeHtml(p.name)}</td>
        ${(pvm.verifiers || []).map((v) => `<td>${p.counts?.[v] ? p.counts[v] : '–'}</td>`).join('')}
        <td><strong>${p.total || 0}</strong></td>
      </tr>`).join('');
      const pvmFoot = `<tfoot><tr>
        <td>Verifier Total</td>
        ${(pvm.verifiers || []).map((v) => `<td>${pvm.verifier_totals?.[v] || 0}</td>`).join('')}
        <td><span class="wvd-grand">${pvm.grand_total || 0}</span></td>
      </tr></tfoot>`;

      // 3b · Verifier summary
      const verSum = (dash.verifier_summary || []).map((v) => {
        const pills = [
          v.verified ? wvdPill(`Verified: ${v.verified}`, 'ok') : '',
          v.correction_sent ? wvdPill(`Correction Sent: ${v.correction_sent}`, 'bad') : '',
          v.correction_ack ? wvdPill(`Correction Acknowledged: ${v.correction_ack}`, 'ack') : '',
          v.pending ? wvdPill(`Pending Verification: ${v.pending}`, 'warn') : '',
        ].filter(Boolean).join('');
        const notes = (v.corrections || []).map((c) => `
          <div class="wvd-corr-note">
            <div><strong>${escapeHtml(c.status)} (${escapeHtml(c.employee)}):</strong> ${escapeHtml(c.project)}</div>
            <div class="wvd-muted">Task SR :- ${c.sr ?? '—'} &nbsp;|&nbsp; ${escapeHtml(c.task_type || '—')}</div>
            ${c.note ? `<div class="wvd-muted">Note :- ${escapeHtml(c.note)}</div>` : ''}
          </div>`).join('');
        return `<div class="wvd-ver-col">
          <div class="wvd-emp-head"><span>${escapeHtml((v.name || '').toUpperCase())}</span><em>${v.total} verified</em></div>
          <div class="wvd-pills">${pills}</div>
          ${notes}
        </div>`;
      }).join('') || '<div class="wvd-muted">No verifier activity</div>';

      // 4 · Correction log
      const corrPills = (dash.correction_log?.by_employee || [])
        .map((e) => `<span class="wvd-corr-count">${escapeHtml(e.name)}: ${e.count}</span>`)
        .join('');
      const corrItems = (dash.correction_log?.items || []).map((i) => `
        <div class="wvd-corr-row">
          <span>${escapeHtml(i.employee)} — ${escapeHtml(i.project)} (SR ${i.sr ?? '—'})</span>
          <em>${escapeHtml(i.status)}</em>
        </div>`).join('') || '<div class="wvd-muted">No corrections in this range</div>';

      // 4b · Updation log (employee-wise groups, task-wise rows)
      const ul = dash.updation_log || { by_employee: [], items: [] };
      const ulPills = (ul.by_employee || [])
        .map((e) => `<span class="wvd-corr-count">${escapeHtml(e.name)}: ${e.requests} (${e.open} open · ${e.resubmitted} resubmitted)</span>`)
        .join('');
      const ulByEmp = {};
      (ul.items || []).forEach((i) => {
        if (!ulByEmp[i.employee]) ulByEmp[i.employee] = [];
        ulByEmp[i.employee].push(i);
      });
      const ulGroups = (ul.by_employee || []).map((e) => {
        const rows = (ulByEmp[e.name] || []).map((i) => `<tr>
            <td>${i.sr ?? '—'}</td>
            <td>${i.round}</td>
            <td>${escapeHtml(i.project)}</td>
            <td class="wvd-desc">${escapeHtml(i.description || '—')}</td>
            <td>${escapeHtml(i.task_type)}</td>
            <td>${escapeHtml(fmtWvdDateTime(i.requested_at))}</td>
            <td>${escapeHtml(i.requested_by)}</td>
            <td class="wvd-desc">${i.note ? escapeHtml(i.note) : '—'}</td>
            <td>${i.extra_work_hours ? escapeHtml(fmtWorkedHours(i.extra_work_hours)) : '—'}${i.new_due_at ? `<br><small>New due: ${escapeHtml(fmtWvdDateTime(i.new_due_at))}</small>` : ''}</td>
            <td>${escapeHtml(i.status)}${i.resubmitted_at ? `<br><small>${escapeHtml(fmtWvdDateTime(i.resubmitted_at))} · ${fmtHrs(i.resubmit_hours)} office hrs</small>` : ''}</td>
          </tr>`).join('');
        return `<div class="wvd-upd-emp">
          <div class="wvd-emp-head"><span>${escapeHtml((e.name || '').toUpperCase())}</span><em>${e.requests} ${e.requests === 1 ? 'updation' : 'updations'} · ${e.tasks} ${e.tasks === 1 ? 'task' : 'tasks'}</em></div>
          <div class="wvd-table-wrap"><table class="wvd-matrix wvd-detail">
            <thead><tr>
              <th>SR</th><th>ROUND</th><th>PROJECT</th><th>TASK DESCRIPTION</th><th>TASK TYPE</th>
              <th>REQUESTED</th><th>REQUESTED BY</th><th>UPDATION NOTE</th><th>EXTRA WORK / NEW DUE</th><th>STATUS</th>
            </tr></thead>
            <tbody>${rows}</tbody>
          </table></div>
        </div>`;
      }).join('');

      // 5a · Completion time
      const ct = dash.completion_time || {};
      const maxAvg = Math.max(1, ...(ct.by_employee || []).map((e) => e.avg_hrs || 0));
      const bars = (ct.by_employee || []).map((e) => {
        const w = Math.round(((e.avg_hrs || 0) / maxAvg) * 100);
        return `<div class="wvd-bar-row">
          <span class="wvd-bar-name">${escapeHtml((e.name || '').toUpperCase())}</span>
          <div class="wvd-bar-track"><i style="width:${w}%"></i></div>
          <span class="wvd-bar-val">${fmtHrs(e.avg_hrs)} <small>(n=${e.n})</small></span>
        </div>`;
      }).join('');
      const ctRows = (ct.rows || []).map((r) => `<tr>
        <td>${r.sr ?? '—'}</td>
        <td>${escapeHtml(r.employee)}</td>
        <td>${escapeHtml(r.project)}</td>
        <td class="wvd-desc">${escapeHtml(r.description || '—')}</td>
        <td>${escapeHtml(r.task_type)}</td>
        <td>${escapeHtml(fmtWvdDateTime(r.assigned_at))}</td>
        <td>${escapeHtml(fmtWvdDateTime(r.accepted_at))}</td>
        <td>${escapeHtml(fmtWvdDateTime(r.submitted_at))}</td>
        <td>${fmtHrs(r.hours)}</td>
      </tr>`).join('') || `<tr><td colspan="9" class="empty-state">No matched assignment → submission pairs</td></tr>`;

      // 5b · Verify turnaround
      const vt = dash.verify_turnaround || {};
      const vtSumRows = (vt.by_verifier || []).map((v) => `<tr>
        <td>${escapeHtml((v.name || '').toUpperCase())}</td>
        <td>${v.tasks}</td>
        <td>${v.same_day}/${v.tasks}</td>
        <td>${fmtHrs(v.avg_hrs != null ? v.avg_hrs : v.avg_days)}</td>
        <td>${fmtHrs(v.slowest_hrs != null ? v.slowest_hrs : v.slowest_days)}</td>
      </tr>`).join('');
      const vtRows = (vt.rows || []).map((r) => `<tr>
        <td>${r.sr ?? '—'}</td>
        <td>${escapeHtml(r.employee)}</td>
        <td>${escapeHtml(r.verifier)}</td>
        <td>${escapeHtml(r.project)}</td>
        <td class="wvd-desc">${escapeHtml(r.description || '—')}</td>
        <td>${escapeHtml(fmtWvdDateTime(r.started_at || r.accepted_at))}</td>
        <td>${escapeHtml(fmtWvdDateTime(r.verified_at))}</td>
        <td>${fmtHrs(r.hours != null ? r.hours : r.days)}</td>
      </tr>`).join('') || `<tr><td colspan="8" class="empty-state">No verification turnaround data</td></tr>`;

      const wvdStat = (value, label, icon, tone = '') => `
        <div class="wvd-stat${tone ? ` wvd-stat-${tone}` : ''}">
          <span class="wvd-stat-icon">${tfIcon(icon)}</span>
          <strong>${escapeHtml(String(value ?? '—'))}</strong>
          <span class="wvd-stat-label">${escapeHtml(label)}</span>
        </div>`;
      const wvdSectionHead = (icon, title, subtitle) => `
        <h2>
          <span class="wvd-sec-icon">${tfIcon(icon)}</span>
          <span class="wvd-sec-heading">${escapeHtml(title)}<small>${escapeHtml(subtitle)}</small></span>
        </h2>`;

      return `<article class="wvd" id="wvdReport">
        <div class="wvd-report-meta">
          <span>${escapeHtml(srLabel)}</span>
          ${fromTo ? `<span class="wvd-report-period">${tfIcon('calendar')}<span>${fromTo}</span></span>` : ''}
        </div>

        <div class="wvd-stats">
          ${wvdStat(s.total_tasks || 0, 'TOTAL TASKS', 'clipboard')}
          ${wvdStat(s.employees || 0, 'EMPLOYEES', 'users')}
          ${wvdStat(s.verified || 0, 'VERIFIED', 'done', 'ok')}
          ${wvdStat(s.pending_verify || 0, 'PENDING VERIFY', 'hourglass', 'warn')}
          ${wvdStat(s.corrections_sent || 0, 'CORRECTIONS SENT', 'repeat', 'bad')}
        </div>

        <section class="wvd-sec">
          ${wvdSectionHead('users', '1 · Work by employee', 'total + status + project breakdown')}
          <div class="wvd-emp-grid">${empCols}</div>
        </section>

        <section class="wvd-sec">
          ${wvdSectionHead('clipboard', '2 · Project × employee matrix', 'how much work each person did per project')}
          ${wvdMatrix(pemHeads, pemRows || `<tr><td colspan="${pemHeads.length}" class="empty-state">No data</td></tr>`, pem.employees?.length ? pemFoot : '')}
        </section>

        <section class="wvd-sec">
          ${wvdSectionHead('verify', '3 · Project × verifier matrix', 'who verified tasks on which project')}
          ${wvdMatrix(pvmHeads, pvmRows || `<tr><td colspan="${Math.max(2, pvmHeads.length)}" class="empty-state">No data</td></tr>`, pvm.verifiers?.length ? pvmFoot : '')}
        </section>

        <section class="wvd-sec">
          ${wvdSectionHead('users', '3b · Verifier summary', 'total verifications + status')}
          <div class="wvd-ver-grid">${verSum}</div>
        </section>

        <section class="wvd-sec">
          ${wvdSectionHead('repeat', '4 · Correction log', 'who was asked for corrections, how many times')}
          <div class="wvd-corr-pills">${corrPills || '<span class="wvd-muted">None</span>'}</div>
          <div class="wvd-corr-list">${corrItems}</div>
          <p class="wvd-footnote">* “Correction Acknowledged” and “Correction Sent” statuses are counted as corrections.</p>
        </section>

        <section class="wvd-sec">
          ${wvdSectionHead('pencil', '4b · Updation log', 'updation requests sent to employees, task-wise and employee-wise')}
          <div class="wvd-stats wvd-stats-4">
            ${wvdStat(ul.total_requests || 0, 'UPDATION REQUESTS', 'pencil', 'bad')}
            ${wvdStat(ul.open || 0, 'AWAITING UPDATE', 'hourglass', 'warn')}
            ${wvdStat(ul.resubmitted || 0, 'RESUBMITTED', 'done', 'ok')}
            ${wvdStat((ul.by_employee || []).length, 'EMPLOYEES', 'users', 'info')}
          </div>
          <div class="wvd-corr-pills">${ulPills || '<span class="wvd-muted">None</span>'}</div>
          ${ulGroups || '<div class="wvd-muted">No updation requests in this range</div>'}
          <p class="wvd-footnote">* Updation note is stored on the task only for the latest request. Extra work hours and new due dates are matched to the request they were given with.</p>
        </section>

        <section class="wvd-sec">
          ${wvdSectionHead('clock', '5 · Time analysis', 'how long employees take to finish work, and how long verification takes')}

          <h3 class="wvd-subsection-title"><span class="wvd-sec-icon">${tfIcon('clock')}</span><span>5a · Task completion time <em>task assigned → submitted for verification</em></span></h3>
          <p class="wvd-help">How this is measured: assigned time stamp → sent for verification. <strong>Time Taken uses office hours</strong> (9:30–18:30, lunch 1–2, Sunday off) — not full clock hours.</p>
          <div class="wvd-stats wvd-stats-4">
            ${wvdStat(ct.matched || 0, 'TASKS MATCHED', 'clipboard', 'bad')}
            ${wvdStat(fmtHrs(ct.avg_hrs), 'AVERAGE (OFFICE HRS)', 'clock', 'info')}
            ${wvdStat(fmtHrs(ct.fastest_hrs), 'FASTEST', 'done', 'ok')}
            ${wvdStat(fmtHrs(ct.slowest_hrs), 'SLOWEST', 'hourglass', 'bad')}
          </div>
          <div class="wvd-bars">${bars}</div>
          <div class="wvd-table-wrap"><table class="wvd-matrix wvd-detail">
            <thead><tr>
              <th>SR</th><th>EMPLOYEE</th><th>PROJECT</th><th>TASK DESCRIPTION</th><th>TASK TYPE</th>
              <th>ASSIGNED (TIME STAMP)</th><th>Accepted Time</th><th>SUBMITTED FOR VERIFICATION</th><th>TIME TAKEN (OFFICE HRS)</th>
            </tr></thead>
            <tbody>${ctRows}</tbody>
          </table></div>

          <h3 class="wvd-subsection-title"><span class="wvd-sec-icon">${tfIcon('verify')}</span><span>5b · Verification turnaround time <em>Start Verification → marked Verified</em></span></h3>
          <p class="wvd-help">How this is measured: when the verifier clicked <strong>Start Verification</strong> → when they marked <strong>Verified</strong>. Duration uses <strong>office hours</strong> (not whole calendar days).</p>
          <div class="wvd-stats wvd-stats-4">
            ${wvdStat(vt.measured || 0, 'TASKS MEASURED', 'verify', 'bad')}
            ${wvdStat(`${vt.same_day || 0}/${vt.measured || 0}`, 'VERIFIED SAME DAY', 'done', 'ok')}
            ${wvdStat(fmtHrs(vt.avg_hrs != null ? vt.avg_hrs : vt.avg_days), 'AVERAGE TURNAROUND', 'clock', 'info')}
            ${wvdStat(fmtHrs(vt.slowest_hrs != null ? vt.slowest_hrs : vt.slowest_days), 'SLOWEST', 'hourglass', 'bad')}
          </div>
          ${vtSumRows ? `<div class="wvd-table-wrap"><table class="wvd-matrix">
            <thead><tr><th>VERIFIER</th><th>TASKS</th><th>SAME-DAY</th><th>AVG TURNAROUND</th><th>SLOWEST</th></tr></thead>
            <tbody>${vtSumRows}</tbody>
          </table></div>` : ''}
          <div class="wvd-table-wrap"><table class="wvd-matrix wvd-detail">
            <thead><tr>
              <th>SR</th><th>SUBMITTED BY</th><th>VERIFIER</th><th>PROJECT</th><th>TASK DESCRIPTION</th>
              <th>START VERIFICATION</th><th>VERIFIED</th><th>TIME TAKEN (OFFICE HRS)</th>
            </tr></thead>
            <tbody>${vtRows}</tbody>
          </table></div>
        </section>

        <footer class="wvd-footer">Generated from TaskFlow · Work &amp; Verification Dashboard</footer>
      </article>`;
    }

    function fillTdFilters(emps) {
      const personSel = document.getElementById('tdPerson');
      const deptSel = document.getElementById('tdDept');
      const personId = personSel?.value || '';
      const dept = deptSel?.value || '';
      if (personSel) {
        const sortedEmps = sortByLabel(emps, 'name');
        personSel.innerHTML = ['<option value="">All employees</option>']
          .concat(sortedEmps.map((e) => `<option value="${escapeHtml(String(e.id))}">${escapeHtml(e.name)}</option>`)).join('');
        personSel.value = personId;
      }
      if (deptSel && !deptSel.dataset.filled) {
        const depts = [...new Set(emps.map((e) => e.department || e.portfolio?.department).filter(Boolean))]
          .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
        deptSel.innerHTML = ['<option value="">All departments</option>']
          .concat(depts.map((d) => `<option value="${escapeHtml(d)}">${escapeHtml(d)}</option>`)).join('');
        deptSel.dataset.filled = '1';
        deptSel.value = dept;
      }
    }

    // Default From = 1st of this month, To = today (local dates, YYYY-MM-DD)
    function fillTdDateDefaults() {
      const fromEl = document.getElementById('tdFrom');
      const toEl = document.getElementById('tdTo');
      const pad = (n) => String(n).padStart(2, '0');
      const now = new Date();
      const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      if (fromEl && !fromEl.value) fromEl.value = ymd(new Date(now.getFullYear(), now.getMonth(), 1));
      if (toEl && !toEl.value) toEl.value = ymd(now);
    }

    let _dbCal = null;
    function dbCalYmd(d) { return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
    function dbCalAddDays(iso, n) { const [y,m,d]=iso.split('-').map(Number); return dbCalYmd(new Date(y,m-1,d+n)); }
    function dbCalRender() {
      const root = document.getElementById('view-dashboard');
      if (!root || !_dbCal) return;
      const { y, m, selected, holidays, calendarImages, leaveCounts, leaveNames, taskCounts } = _dbCal;
      const first = new Date(y, m, 1);
      const daysInMonth = new Date(y, m + 1, 0).getDate();
      const monthLabel = first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
      const todayKey = dbCalYmd(new Date());
      const cells = [];
      for (let i = 0; i < first.getDay(); i++) cells.push(null);
      for (let d = 1; d <= daysInMonth; d++) cells.push(`${y}-${String(m+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`);
      while (cells.length % 7) cells.push(null);
      const weekDays = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
      const department = String(state.user?.department || '').toLowerCase().replace(/[^a-z]/g, '');
      const isChristmasPortal = String(state.user?.role || '').toLowerCase() === 'admin'
        || department === 'enggdivision'
        || department === 'engineeringdivision';
      const esc = (v) => escapeHtml(String(v ?? ''));
      const grid = document.getElementById('dbCalendar');
      if (grid) {
        grid.innerHTML = weekDays.map((w)=>`<div class="tf-dash-cal-wd">${w}</div>`).join('') + cells.map((iso) => {
          if (!iso) return `<div class="tf-dash-cal-day is-empty" aria-hidden="true"></div>`;
          const hol = holidays[iso] || '';
          const images = calendarImages[iso] || [];
          const leaves = leaveCounts[iso] || 0;
          const tasks = taskCounts[iso] || 0;
          const christmasDay = isChristmasPortal && isChristmasSeason() && y === 2026 && m === 11 && Number(iso.slice(8)) === 25;
          const cls = ['tf-dash-cal-day', iso===todayKey?'is-today':'', iso===selected?'is-selected':'', hol?'is-holiday':'', christmasDay?'is-christmas-day':''].filter(Boolean).join(' ');
          const festivalTitle = hol || images.map((image) => image.title).find((title) => title && title !== 'Calendar image') || '';
          const treeUrl = window.__xmasTreeUrl || '';
          return `<button type="button" class="${cls}" data-db-cal-day="${iso}" aria-label="${esc(`${iso}${festivalTitle ? `, ${festivalTitle}` : ''}${leaves ? `, ${leaves} on leave` : ''}`)}">
            <span class="tf-dash-cal-num">${Number(iso.slice(8))}</span>
            ${christmasDay && treeUrl ? `<img class="tf-christmas-cal-tree-img" src="${esc(treeUrl)}" alt="Christmas Tree" aria-label="Christmas" draggable="false">` : christmasDay ? '<span class="tf-christmas-cal-tree" aria-label="Christmas">🎄</span>' : ''}
            ${hol && !images.length ? `<span class="tf-dash-cal-hol">${esc(hol)}</span>` : ''}
            ${images.map((image) => {
              const imageTitle = image.title && image.title !== 'Calendar image' ? image.title : hol || 'Calendar image';
              return `<img class="tf-dash-cal-image" src="${esc(image.image_url)}" alt="${esc(imageTitle)}" title="${esc(imageTitle)}" loading="lazy">`;
            }).join('')}
            ${festivalTitle ? `<span class="tf-dash-cal-hover-tip">Festival: ${esc(festivalTitle)}</span>` : ''}
            ${leaves ? `<span class="tf-dash-cal-label">${leaves} on leave</span>` : ''}
            ${!leaves && tasks ? `<span class="tf-dash-cal-label is-task">${tasks} task${tasks===1?'':'s'}</span>` : ''}
          </button>`;
        }).join('');
        grid.querySelectorAll('[data-db-cal-day]').forEach((btn) => {
          btn.addEventListener('click', () => { _dbCal.selected = btn.getAttribute('data-db-cal-day'); dbCalRender(); });
        });
      }
      const monthEl = document.getElementById('dbCalMonth');
      if (monthEl) monthEl.textContent = monthLabel;
      const detailDate = document.getElementById('dbCalDetailDate');
      const detailText = document.getElementById('dbCalDetailText');
      const sel = selected || todayKey;
      const leaves = leaveCounts[sel] || 0;
      const names = (leaveNames && leaveNames[sel]) || [];
      if (detailDate) detailDate.textContent = sel;
      if (detailText) {
        detailText.textContent = leaves
          ? `${leaves} on leave${names.length ? ` (${names.join(', ')})` : ''}`
          : 'No leave on this date.';
      }
    }

    if (_christmasSeasonHandler) {
      window.removeEventListener('tf-christmas-season-changed', _christmasSeasonHandler);
    }
    _christmasSeasonHandler = dbCalRender;
    window.addEventListener('tf-christmas-season-changed', _christmasSeasonHandler);

    function bindDashboardEvents() {
      const root = document.getElementById('view-dashboard');
      if (!root || root.dataset.bound === '1') return;
      root.dataset.bound = '1';
      root.querySelector('#dbCalPrev')?.addEventListener('click', () => { if(!_dbCal) return; const d=new Date(_dbCal.y,_dbCal.m-1,1); _dbCal.y=d.getFullYear(); _dbCal.m=d.getMonth(); dbCalRender(); });
      root.querySelector('#dbCalNext')?.addEventListener('click', () => { if(!_dbCal) return; const d=new Date(_dbCal.y,_dbCal.m+1,1); _dbCal.y=d.getFullYear(); _dbCal.m=d.getMonth(); dbCalRender(); });
      root.querySelector('#dbCalToday')?.addEventListener('click', () => { if(!_dbCal) return; const n=new Date(); _dbCal.y=n.getFullYear(); _dbCal.m=n.getMonth(); _dbCal.selected=dbCalYmd(n); dbCalRender(); });

      const appendDashMsg = (who, text, thinking = false) => {
        const log = document.getElementById('dbAiLog');
        if (!log) return null;
        const wrap = document.createElement('div');
        wrap.className = `tf-dash-ai-msg tf-dash-ai-msg--${who}${thinking ? ' is-thinking' : ''}`;
        if (who === 'bot') {
          const avatar = document.createElement('div');
          avatar.className = 'tf-dash-ai-avatar';
          avatar.textContent = 'DB';
          wrap.appendChild(avatar);
        }
        const bubble = document.createElement('div');
        bubble.className = 'tf-dash-ai-bubble';
        const p = document.createElement('p');
        p.textContent = String(text || '');
        bubble.appendChild(p);
        wrap.appendChild(bubble);
        log.appendChild(wrap);
        log.scrollTop = log.scrollHeight;
        return wrap;
      };

      const sendPrompt = async (raw) => {
        const prompt = String(raw || '').trim();
        if (!prompt) return;
        const input = document.getElementById('dbAiInput');
        const sendBtn = document.getElementById('dbAiSend');
        if (input) input.value = '';
        appendDashMsg('user', prompt);
        const thinking = appendDashMsg('bot', 'Thinking...', true);
        if (sendBtn) sendBtn.disabled = true;
        if (input) input.disabled = true;
        try {
          const data = await api('/bot/ask', { method: 'POST', body: { question: prompt } });
          thinking?.remove();
          appendDashMsg('bot', data?.answer || 'No response.');
        } catch (err) {
          thinking?.remove();
          appendDashMsg('bot', `Error: ${err.message || 'Could not reach DIP Bot.'}`);
        } finally {
          if (sendBtn) sendBtn.disabled = false;
          if (input) { input.disabled = false; input.focus(); }
        }
      };

      const dateFromInput = root.querySelector('#dbDateFrom');
      const dateToInput = root.querySelector('#dbDateTo');
      const clearRangeValidity = () => {
        dateFromInput?.setCustomValidity('');
        dateToInput?.setCustomValidity('');
      };
      dateFromInput?.addEventListener('input', clearRangeValidity);
      dateToInput?.addEventListener('input', clearRangeValidity);
      root.querySelector('#dbApplyRange')?.addEventListener('click', () => {
        const from = dateFromInput?.value || '';
        const to = dateToInput?.value || '';
        if (!from || !to || from > to) {
          const message = !from || !to ? 'Choose both dates.' : 'Start date must be on or before end date.';
          dateFromInput?.setCustomValidity(message);
          dateToInput?.setCustomValidity(message);
          (from > to ? dateFromInput : (!from ? dateFromInput : dateToInput))?.reportValidity();
          return;
        }
        loadDashboard();
      });
      root.querySelector('#dbRefreshBtn')?.addEventListener('click', () => loadDashboard({ force: true }));
      root.querySelectorAll('[data-db-nav]').forEach((el) => {
        el.addEventListener('click', () => {
          const key = el.getAttribute('data-db-nav');
          if (key) switchView(key);
        });
      });
      root.querySelectorAll('[data-db-prompt]').forEach((el) => {
        el.addEventListener('click', () => sendPrompt(el.getAttribute('data-db-prompt')));
      });
      root.querySelector('#dbAiSend')?.addEventListener('click', () => {
        sendPrompt(document.getElementById('dbAiInput')?.value || '');
      });
      root.querySelector('#dbAiInput')?.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        sendPrompt(e.currentTarget?.value || '');
      });
    }


    function renderDashboardSkeletons() {
      const setH = (id, v) => { const el = document.getElementById(id); if (el) el.innerHTML = v; };
      const setT = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
      const skelRows = (n) => Array.from({length:n},()=>`<div class="tf-dash-skel-row"><div class="tf-dash-skel tf-dash-skel-line w60" style="margin:0;flex:1"></div><div class="tf-dash-skel tf-dash-skel-pill"></div></div>`).join('');
      setH('dbProjects', skelRows(5));
      setH('dbProjectHours', skelRows(3));
      setT('dbProjectHoursMeta', 'Tasks in range');
      setH('dbCalendar', `<div class="tf-dash-skel-cal">${Array.from({length:35},()=>'<div class="tf-dash-skel tf-dash-skel-day"></div>').join('')}</div>`);
      setH('dbProgress', `<div>${[85,70,55,40].map(w=>`<div style="margin-bottom:12px"><div class="tf-dash-skel tf-dash-skel-line sm w40"></div><div class="tf-dash-skel tf-dash-skel-line" style="height:8px;width:${w}%;margin:0"></div></div>`).join('')}</div>`);
      const gf = document.getElementById('dbGaugeFill');
      if (gf) { const c = 2 * Math.PI * 52; gf.style.strokeDasharray = String(c); gf.style.strokeDashoffset = String(c); }
      setT('dbScoreValue', '--');
      setT('dbScoreLabel', 'score');
      setT('dbScoreNote', 'Loading report...');
      setH('dbHeatmap', `<div class="tf-dash-skel-heat">${Array.from({length:28},()=>'<div class="tf-dash-skel tf-dash-skel-dot"></div>').join('')}</div>`);
      setH('dbHeatmapLegend', '');
      setH('dbWorkReport', `<div class="tf-dash-skel tf-dash-skel-block"></div><div class="tf-dash-skel tf-dash-skel-block"></div>`);
      setH('dbAiInsights', `<div class="tf-dash-skel tf-dash-skel-line w85"></div><div class="tf-dash-skel tf-dash-skel-line w60"></div>`);
      setH('dbAvailTabs', '');
      setH('dbAvailGrid', `<div class="tf-dash-skel-row"><div class="tf-dash-skel tf-dash-skel-line w60" style="margin:0;flex:1"></div><div class="tf-dash-skel tf-dash-skel-pill"></div></div><div class="tf-dash-skel-row"><div class="tf-dash-skel tf-dash-skel-line w75" style="margin:0;flex:1"></div><div class="tf-dash-skel tf-dash-skel-pill"></div></div>`);
    }
    async function loadDashboard() {
      const root = document.getElementById('view-dashboard');
      if (!root) return;
      renderDashboardSkeletons();
      bindDashboardEvents();

      const setText = (id, value) => { const el = document.getElementById(id); if (el) el.textContent = value; };
      const setHtml = (id, value) => { const el = document.getElementById(id); if (el) el.innerHTML = value; };
      try {
      const isAdmin = state.user?.role === 'admin';
      const projectHoursCard = root.querySelector('.tf-dash-hours');
      if (projectHoursCard) projectHoursCard.hidden = !isAdmin;
      const availCardEl = document.getElementById('dbAvailCard');
      if (availCardEl) availCardEl.hidden = !isAdmin;
      const canVerify = isAdmin || !!state.user?.can_verify;
      const canRating = visOk('rating-report');
      const now = new Date();
      const pad2 = (n) => String(n).padStart(2, '0');
      const ymdLocal = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
      const monthStart = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-01`;
      const todayYmd = ymdLocal(now);
      const esc = (v) => escapeHtml(String(v ?? ''));
      const dateRange = root.querySelector('#dbDateRange');
      const dateFromInput = root.querySelector('#dbDateFrom');
      const dateToInput = root.querySelector('#dbDateTo');
      if (dateRange) dateRange.hidden = !isAdmin;
      if (isAdmin && dateFromInput && dateToInput) {
        if (!dateFromInput.value || !dateToInput.value) {
          const defaultFrom = new Date(now);
          defaultFrom.setDate(defaultFrom.getDate() - 29);
          dateFromInput.value = ymdLocal(defaultFrom);
          dateToInput.value = todayYmd;
        }
        if (dateFromInput.value > dateToInput.value) {
          const message = 'Start date must be on or before end date.';
          dateFromInput.setCustomValidity(message);
          dateFromInput.reportValidity();
          setText('dbSub', message);
          return;
        }
      }
      const rangeFrom = isAdmin ? (dateFromInput?.value || todayYmd) : (() => {
        const d = new Date(now);
        d.setDate(d.getDate() - 30);
        return ymdLocal(d);
      })();
      const rangeTo = isAdmin ? (dateToInput?.value || todayYmd) : todayYmd;
      const dateInRange = (value) => {
        const day = String(value || '').slice(0, 10);
        return !!day && day >= rangeFrom && day <= rangeTo;
      };
      const taskInRange = (task) => {
        const completionEventInRange = (Array.isArray(task.task_events) ? task.task_events : []).some((event) =>
          ['completed', 'send_for_verification', 'verified'].includes(String(event?.action || '').toLowerCase()) &&
          dateInRange(event?.at)
        );
        return [
          task.created_at,
          task.updated_at,
          task.completed_at,
          task.sent_for_verification_at,
          task.verified_at,
          task.target_date,
        ].some(dateInRange) || completionEventInRange;
      };

      setText('dbGreeting', `${isAdmin ? 'Admin dashboard' : 'My dashboard'}`);
      setText('dbSub', `Welcome back, ${state.user?.full_name || state.user?.username || 'User'}. Here is your live workspace summary.`);
      setText('dbDate', now.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }));

      const tasksReq = isAdmin ? api('/tasks/all') : api('/tasks/my');
      const fmsHoursReq = isAdmin
        ? api('/tasks/fms?range=all')
        : Promise.resolve({ rows: [] });
      const verifsReq = canVerify ? api('/tasks/verifications').catch(() => []) : Promise.resolve([]);
      const ticketsReq = api('/tickets').catch(() => []);
      const myRecurringReq = api('/recurring-tasks/my').catch(() => []);
      const recurringReq = isAdmin ? api('/recurring-tasks/all').catch(() => []) : Promise.resolve([]);
      const pendingLeavesReq = isAdmin ? api('/leaves/all?status=Pending').catch(() => []) : Promise.resolve([]);
      const buddyReq = api('/leaves/buddy-requests').catch(() => []);
      const coversReq = isAdmin ? api('/leaves/unresolved-covers').catch(() => []) : Promise.resolve([]);
      const ratingReq = canRating
        ? api(`/rating-report?from=${isAdmin ? rangeFrom : monthStart}&to=${isAdmin ? rangeTo : todayYmd}`).catch(() => null)
        : Promise.resolve(null);
      const holidaysReq = api('/hr/office-holidays').catch(() => ({ holidays: [] }));
      const allLeavesReq = isAdmin ? api('/leaves/all').catch(() => []) : api('/leaves/my').catch(() => []);
      const dprFrom = rangeFrom;
      let dprQuery = supabase.from('dpr_reports')
        .select('id, site, date, created_at, report_type');
      dprQuery = isAdmin
        ? dprQuery.or(`and(date.gte.${rangeFrom},date.lte.${rangeTo}),and(created_at.gte.${rangeFrom}T00:00:00,created_at.lte.${rangeTo}T23:59:59)`)
        : dprQuery.or(`date.gte.${dprFrom},created_at.gte.${dprFrom}T00:00:00`);
      const dprReq = dprQuery
        .order('created_at', { ascending: false })
        .limit(500)
        .then(({ data, error }) => {
          if (error) { console.warn('[dashboard] DPR fetch failed', error); return []; }
          return data || [];
        }).catch((e) => { console.warn('[dashboard] DPR fetch failed', e); return []; });

      const freeStatusReq = isAdmin ? api('/employees/free-status').catch((e) => {
        console.warn('[dashboard] free-status fetch failed:', e?.message || e);
        return { error: e?.message || 'Could not load team availability.' };
      }) : Promise.resolve([]);

      const [tasks, fmsHoursData, verifs, tickets, myRecurring, recurringAll, pendingLeaves, buddyReqs, covers, ratingData, holidaysData, allLeaves, dprRows, freeStatusRows] = await Promise.all([
        tasksReq.catch(() => []),
        fmsHoursReq,
        verifsReq, ticketsReq, myRecurringReq, recurringReq, pendingLeavesReq, buddyReq, coversReq, ratingReq, holidaysReq, allLeavesReq, dprReq,
        freeStatusReq,
      ]);

      const allTaskList = Array.isArray(tasks)
        ? tasks.filter((task) => String(task?.status || '').trim().toLowerCase() !== 'rejected')
        : [];
      if (!Array.isArray(fmsHoursData?.rows)) {
        throw new Error('FMS employee hours were not returned.');
      }
      const fmsHoursByTaskId = new Map();
      fmsHoursData.rows.forEach((row) => {
        const taskId = String(row?.id || '');
        const hours = Number(row?.employee_hours_taken);
        if (!taskId || !Number.isFinite(hours)) {
          throw new Error('FMS employee hours contain an invalid task row.');
        }
        fmsHoursByTaskId.set(taskId, hours);
      });
      const taskList = isAdmin ? allTaskList.filter(taskInRange) : allTaskList;
      // Calendar (HR-style): holidays + leave/task markers
      const holidayRows = Array.isArray(holidaysData?.holidays) ? holidaysData.holidays : (Array.isArray(holidaysData) ? holidaysData : []);
      const holidayMap = {};
      const calendarImageMap = {};
      const addCalendarImageRange = (row, fallbackId) => {
        const from = String(row.from || row.from_date || row.date || '').slice(0,10);
        const to = String(row.to || row.to_date || row.from || row.from_date || row.date || from).slice(0,10);
        const imageUrl = row.image_url || row.url || '';
        if (!from || !imageUrl) return;
        const image = {
          id: row.id || fallbackId,
          image_url: imageUrl,
          title: row.name || row.title || 'Calendar image',
        };
        let cur = from, guard = 0;
        while (cur && cur <= to && guard < 366) {
          const dayImages = (calendarImageMap[cur] ||= []);
          if (!dayImages.some((existing) => existing.image_url === imageUrl)) dayImages.push(image);
          cur = dbCalAddDays(cur, 1); guard += 1;
        }
      };
      holidayRows.forEach((h) => {
        const from = String(h.from || h.from_date || h.date || '').slice(0,10);
        const to = String(h.to || h.to_date || h.from || h.from_date || h.date || from).slice(0,10);
        const name = h.name || h.title || h.holiday_name || 'Holiday';
        if (!from) return;
        addCalendarImageRange(h, `holiday-image-${from}`);
        let cur = from, guard = 0;
        while (cur && cur <= to && guard < 366) { holidayMap[cur] = name; cur = dbCalAddDays(cur, 1); guard += 1; }
      });
      (Array.isArray(holidaysData?.calendar_images) ? holidaysData.calendar_images : [])
        .forEach((image, index) => addCalendarImageRange(image, `calendar-image-${index}`));
      const leaveCounts = {};
      const leaveNames = {};
      (Array.isArray(allLeaves) ? allLeaves : []).forEach((l) => {
        if (String(l.status || '').toLowerCase() === 'rejected') return;
        const from = String(l.from_date || '').slice(0,10);
        const to = String(l.to_date || l.from_date || '').slice(0,10);
        if (!from) return;
        const name = l.employee_name || l.profile?.full_name || l.profiles?.full_name || l.user?.full_name || l.requester?.full_name || l.name || 'Employee';
        let cur = from, guard = 0;
        while (cur && cur <= to && guard < 366) {
          leaveCounts[cur] = (leaveCounts[cur] || 0) + 1;
          if (!leaveNames[cur]) leaveNames[cur] = [];
          if (!leaveNames[cur].includes(name)) leaveNames[cur].push(name);
          cur = dbCalAddDays(cur, 1); guard += 1;
        }
      });
      const taskCounts = {};
      taskList.forEach((t) => {
        const due = String(t.target_date || '').slice(0,10);
        if (due) taskCounts[due] = (taskCounts[due] || 0) + 1;
      });
      const calNow = new Date();
      if (!_dbCal) _dbCal = { y: calNow.getFullYear(), m: calNow.getMonth(), selected: todayYmd, holidays: holidayMap, calendarImages: calendarImageMap, leaveCounts, leaveNames, taskCounts };
      else { _dbCal.holidays = holidayMap; _dbCal.calendarImages = calendarImageMap; _dbCal.leaveCounts = leaveCounts; _dbCal.leaveNames = leaveNames; _dbCal.taskCounts = taskCounts; if (!_dbCal.selected) _dbCal.selected = todayYmd; }
      dbCalRender();

      const openTickets = (Array.isArray(tickets) ? tickets : []).filter((t) => String(t.status || '') === 'Open').length;
      const pendingVerifs = Array.isArray(verifs) ? verifs.length : 0;
      const pendingLeavesCount = (Array.isArray(pendingLeaves) ? pendingLeaves.length : 0) + (Array.isArray(covers) ? covers.length : 0);
      const buddyCount = Array.isArray(buddyReqs) ? buddyReqs.length : 0;
      const myRecurringPending = (Array.isArray(myRecurring) ? myRecurring : []).filter((t) => {
        const st = t.instance?.status;
        return st !== 'Completed' && st !== 'NotApplicable';
      }).length;
      const overdueRecurring = isAdmin ? (Array.isArray(recurringAll) ? recurringAll : []).filter((t) => t.is_overdue).length : 0;

      const isDone = (t) => {
        const st = String(t.status || '').toLowerCase();
        const vs = String(t.verification_status || '').toLowerCase();
        return st === 'completed' || st === 'verified' || vs === 'verified' || isClosedOrRejectedTask(t);
      };
      const workOverlapsSelectedRange = (task) => {
        const rangeEndDate = new Date(`${rangeTo}T00:00:00Z`);
        rangeEndDate.setUTCDate(rangeEndDate.getUTCDate() + 1);
        const rangeEndExclusive = rangeEndDate.toISOString().slice(0, 10);
        const rangeStart = Date.parse(`${rangeFrom}T00:00:00+05:30`);
        const rangeEnd = Date.parse(`${rangeEndExclusive}T00:00:00+05:30`);
        return fmsEmployeeWorkOverlapsRange(task, {
          now,
          rangeStart,
          rangeEnd,
        });
      };
      const isOverdue = (t) => isDelegatedOverdueTask(t, now);
      const isInVerification = (t) => {
        const vs = String(t.verification_status || '').toLowerCase();
        return vs.includes('pending') || vs.includes('verification');
      };

      const doneCount = taskList.filter(isDone).length;
      const overdueCount = taskList.filter(isOverdue).length + overdueRecurring;
      const inProgressCount = taskList.filter((t) => !isDone(t) && String(t.status || '').toLowerCase().includes('progress')).length;
      const pendingCount = taskList.filter((t) => !isDone(t) && !isOverdue(t) && !String(t.status || '').toLowerCase().includes('progress')).length;
      const verificationQueue = taskList.filter((t) => !isDone(t) && isInVerification(t)).length;

      // Projects / sites card
      const nameOf = (v) => {
        if (v == null) return '';
        if (typeof v === 'string' || typeof v === 'number') return String(v).trim();
        if (typeof v === 'object') {
          const candidate = v.name ?? v.project_name ?? v.site_name ?? v.title ?? v.label ?? '';
          return typeof candidate === 'string' || typeof candidate === 'number' ? String(candidate).trim() : '';
        }
        return '';
      };
      const projectMap = new Map();
      (state.master?.projects || []).forEach((p) => {
        const name = nameOf(p?.name ?? p?.project_name ?? p?.site_name ?? p);
        if (!name || name === '[object Object]') return;
        projectMap.set(name.toLowerCase(), { name, total: 0, done: 0 });
      });
      taskList.forEach((t) => {
        const name = nameOf(t.project_name ?? t.project ?? t.site_name ?? t.site);
        if (!name || name === '[object Object]') return;
        const k = name.toLowerCase();
        // Only count tasks for active projects — do not add inactive/deleted projects from task history
        if (!projectMap.has(k)) return;
        const row = projectMap.get(k);
        row.total += 1;
        if (isDone(t)) row.done += 1;
      });
      const projectRows = [...projectMap.values()]
        .map((p) => ({ ...p, pct: p.total ? Math.round((p.done / p.total) * 100) : 0 }))
        .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));

      setHtml('dbProjects', projectRows.length ? projectRows.map((p) => `
        <div class="tf-dash-project-row">
          <div class="tf-dash-project-top">
            <div>
              <div class="tf-dash-project-name">${esc(p.name)}</div>
              <div class="tf-dash-project-meta">${p.total} task${p.total === 1 ? '' : 's'} · ${p.done} done</div>
            </div>
            <strong class="tf-dash-project-pct">${p.pct}%</strong>
          </div>
          <div class="tf-dash-bar"><span style="width:${p.pct}%"></span></div>
        </div>`).join('') : '<div class="tf-dash-empty">No project data available.</div>');

      const hoursByProject = new Map();
      const hoursProjectIds = new Map();
      const hoursProjectNames = new Map();
      (state.master?.projects || []).forEach((project) => {
        const name = nameOf(project?.name ?? project?.project_name ?? project?.site_name ?? project);
        if (!name || name === '[object Object]') return;
        const key = String(project?.id || name.toLowerCase());
        const row = { name, workHours: 0, taskCount: 0, employeeHours: new Map() };
        hoursByProject.set(key, row);
        if (project?.id) hoursProjectIds.set(String(project.id), row);
        hoursProjectNames.set(name.toLowerCase(), row);
      });
      allTaskList.forEach((task) => {
        const projectId = task.project?.id || task.project_id;
        const projectName = nameOf(task.project_name ?? task.project ?? task.site_name ?? task.site);
        const project = (projectId && hoursProjectIds.get(String(projectId)))
          || (projectName && projectName !== '[object Object]'
            ? hoursProjectNames.get(projectName.toLowerCase())
            : null);
        if (!project) return;
        const taskId = String(task.id || '');
        if (!fmsHoursByTaskId.has(taskId)) return;
        const workOverlapsRange = workOverlapsSelectedRange(task);
        const assignedAt = task.assigned_at || task.created_at;
        if (!dateInRange(assignedAt) && !workOverlapsRange) return;
        project.taskCount += 1;
        const employeeHoursTaken = fmsHoursByTaskId.get(taskId);
        project.workHours += employeeHoursTaken;
        const employeeName = nameOf(task.assigned_to_user?.full_name) || 'Unassigned';
        const employee = project.employeeHours.get(employeeName) || { hours: 0, taskCount: 0 };
        employee.hours += employeeHoursTaken;
        employee.taskCount += 1;
        project.employeeHours.set(employeeName, employee);
      });
      const hoursRows = [...hoursByProject.values()]
        .filter((p) => p.workHours > 0)
        .sort((a, b) => b.workHours - a.workHours || a.name.localeCompare(b.name));
      const breakdownRows = [...hoursByProject.values()]
        .filter((p) => p.taskCount > 0)
        .sort((a, b) => b.taskCount - a.taskCount || b.workHours - a.workHours || a.name.localeCompare(b.name));
      const maxProjectHours = Math.max(0, ...hoursRows.map((p) => p.workHours));
      const totalWorkHours = hoursRows.reduce((sum, p) => sum + p.workHours, 0);
      const totalReportTasks = breakdownRows.reduce((sum, p) => sum + p.taskCount, 0);
      const formatHours = (hours) => `${Number(hours).toLocaleString('en-IN', { maximumFractionDigits: 1 })} h`;
      setText('dbProjectHoursMeta', `${formatHours(totalWorkHours)} · ${totalReportTasks} tasks`);
      setHtml('dbProjectHours', hoursRows.length || breakdownRows.length ? (() => {
        const chartWidth = Math.max(640, hoursRows.length * 104 + 80);
        const plotHeight = 220;
        const axisMax = Math.max(1, Math.ceil(maxProjectHours * 1.15));
        const chartTicks = Array.from({ length: 5 }, (_, i) => ({
          value: axisMax * (i / 4),
          percent: i * 25,
        }));
        const chartGrid = chartTicks.filter((tick) => tick.percent > 0).map((tick) => `
          <div class="tf-dash-hours-gridline" style="bottom:${tick.percent}%"></div>`).join('');
        const chartAxisLabels = chartTicks.map((tick) => `
          <span class="tf-dash-hours-axis-label" style="bottom:${tick.percent}%">${Number(tick.value.toFixed(1)).toLocaleString('en-IN')}</span>`).join('');
        const chartBars = hoursRows.map((p) => {
          const barPct = Math.min(100, p.workHours / axisMax * 100);
          const shortName = p.name.length > 14 ? `${p.name.slice(0, 13)}…` : p.name;
          return `
            <div class="tf-dash-hours-column" title="${esc(p.name)}: ${formatHours(p.workHours)}">
              <div class="tf-dash-hours-bar-area">
                <span class="tf-dash-hours-value" style="bottom:calc(${barPct}% + 4px)">${Number(p.workHours).toLocaleString('en-IN', { maximumFractionDigits: 1 })}</span>
                <span class="tf-dash-hours-bar" style="height:${barPct}%"></span>
              </div>
              <span class="tf-dash-hours-project-label" title="${esc(p.name)}">${esc(shortName)}</span>
            </div>`;
        }).join('');
        const employeeBreakdowns = breakdownRows.map((p) => {
          const employees = [...p.employeeHours.entries()]
            .sort((a, b) => b[1].hours - a[1].hours || a[0].localeCompare(b[0]));
          const employeeRows = employees.map(([employee, details]) => `
            <div class="tf-dash-hours-employee">
              <span class="tf-dash-hours-employee-name">${esc(employee)}</span>
              <strong class="tf-dash-hours-employee-total">${formatHours(details.hours)} · ${details.taskCount} task${details.taskCount === 1 ? '' : 's'}</strong>
            </div>`).join('');
          return `
            <div class="tf-dash-hours-project">
              <div class="tf-dash-hours-project-head">
                <span class="tf-dash-hours-project-name">${esc(p.name)}</span>
                <span class="tf-dash-hours-project-summary">${formatHours(p.workHours)} · ${p.taskCount} task${p.taskCount === 1 ? '' : 's'} in range</span>
              </div>
              <div class="tf-dash-hours-employee-list">${employeeRows || '<span class="tf-dash-empty">No employee assignments found.</span>'}</div>
            </div>`;
        }).join('');
        const chart = hoursRows.length ? `
          <div class="tf-dash-hours-chart-wrap">
            <div class="tf-dash-hours-chart" style="width:${chartWidth}px" role="img" aria-label="Bar chart of work hours by project in selected date range">
              <div class="tf-dash-hours-y-axis">
                <span class="tf-dash-hours-axis-title">Hours</span>
                ${chartAxisLabels}
              </div>
              <div class="tf-dash-hours-plot" style="height:${plotHeight}px">
              ${chartGrid}
                <div class="tf-dash-hours-columns">${chartBars}</div>
              </div>
            </div>
          </div>` : '<div class="tf-dash-empty">No accepted work time overlaps the selected date range.</div>';
        return `
          ${chart}
          <details class="tf-dash-hours-breakdowns">
            <summary>Employee work time by project</summary>
            <div class="tf-dash-hours-breakdown-list">${employeeBreakdowns}</div>
          </details>`;
      })() : '<div class="tf-dash-empty">No tasks assigned or accepted during the selected date range.</div>');

      // Overall progress
      const totalTasks = taskList.length;
      const progressRows = [
        { label: 'Completed', value: doneCount, color: 'green', note: `${doneCount} done` },
        { label: 'In progress', value: inProgressCount, color: 'blue', note: `${inProgressCount} active` },
        { label: 'Pending', value: pendingCount, color: 'amber', note: `${pendingCount} waiting` },
        { label: 'Overdue', value: overdueCount, color: 'red', note: `${overdueCount} overdue` },
      ];
      setText('dbProgressMeta', `${totalTasks} task${totalTasks === 1 ? '' : 's'}`);
      setHtml('dbProgress', progressRows.map((r) => {
        const pct = totalTasks ? Math.round((r.value / totalTasks) * 100) : 0;
        return `
          <div class="tf-dash-progress-row">
            <div class="tf-dash-progress-top">
              <span>${r.label}</span>
              <span>${r.note}</span>
            </div>
            <div class="tf-dash-bar tf-dash-bar--${r.color}"><span style="width:${pct}%"></span></div>
          </div>`;
      }).join(''));

      // Score gauge
      const gaugeFill = document.getElementById('dbGaugeFill');
      const radius = 52;
      const circumference = 2 * Math.PI * radius;
      if (gaugeFill) {
        gaugeFill.style.strokeDasharray = String(circumference);
        gaugeFill.style.strokeDashoffset = String(circumference);
      }
      let score = 0;
      let scoreNote = 'No report data available.';
      let scoreLabel = 'score';
      let scoreTitle = 'Performance report';
      if (ratingData?.summary && (ratingData.summary.total || 0) > 0) {
        const avg = Number(ratingData.summary.avg_rating || 0);
        score = Math.max(0, Math.min(100, Math.round((avg / 5) * 100)));
        scoreLabel = `${avg.toFixed(1)}/5`;
        scoreNote = `${ratingData.summary.total} rated task${ratingData.summary.total === 1 ? '' : 's'} ${isAdmin ? 'in the selected range' : 'this month'}.`;
        scoreTitle = 'Rating report';
      } else {
        score = totalTasks ? Math.round((doneCount / totalTasks) * 100) : 0;
        scoreLabel = `${score}%`;
        scoreNote = totalTasks ? `${doneCount} of ${totalTasks} tasks completed.` : 'No task data available yet.';
        scoreTitle = 'Completion score';
      }
      setText('dbScoreTitle', scoreTitle);
      setText('dbScoreValue', String(score));
      setText('dbScoreLabel', scoreLabel);
      setText('dbScoreNote', scoreNote);
      if (gaugeFill) {
        const offset = circumference - (score / 100) * circumference;
        gaugeFill.style.strokeDashoffset = String(offset);
      }

      // Heatmap activity follows the selected admin range; other users retain the last 28 days.
      const days = [];
      const heatmapStart = isAdmin ? new Date(`${rangeFrom}T00:00:00`) : new Date(now);
      const heatmapEnd = isAdmin ? new Date(`${rangeTo}T00:00:00`) : new Date(now);
      if (!isAdmin) heatmapStart.setDate(heatmapStart.getDate() - 27);
      for (const d = new Date(heatmapStart); d <= heatmapEnd; d.setDate(d.getDate() + 1)) {
        days.push(ymdLocal(d));
      }
      setText('dbHeatmapMeta', isAdmin
        ? `${rangeFrom} to ${rangeTo}`
        : 'Last 28 days');
      const counts = new Map(days.map((d) => [d, 0]));
      taskList.forEach((t) => {
        const candidates = [t.completed_at, t.updated_at, t.target_date, t.created_at];
        const seen = new Set();
        candidates.forEach((c) => {
          const day = String(c || '').slice(0, 10);
          if (!day || seen.has(day) || !counts.has(day)) return;
          seen.add(day);
          counts.set(day, (counts.get(day) || 0) + 1);
        });
      });
      const maxCount = Math.max(1, ...counts.values());
      const levelFor = (n) => (!n ? 0 : n / maxCount <= 0.25 ? 1 : n / maxCount <= 0.5 ? 2 : n / maxCount <= 0.75 ? 3 : 4);
      setHtml('dbHeatmap', `<div class="tf-dash-heatmap-grid">${days.map((day) => {
        const n = counts.get(day) || 0;
        return `<span class="tf-dash-dot lvl-${levelFor(n)}" title="${esc(day)}: ${n} activity"></span>`;
      }).join('')}</div>`);
      setHtml('dbHeatmapLegend', `<span>Less</span><span class="tf-dash-dot lvl-0"></span><span class="tf-dash-dot lvl-1"></span><span class="tf-dash-dot lvl-2"></span><span class="tf-dash-dot lvl-3"></span><span class="tf-dash-dot lvl-4"></span><span>More</span>`);

      const projectsNav = visOk('sites') ? 'sites' : (visOk('project-mgmt') ? 'project-mgmt' : 'my');
      root.querySelector('.tf-dash-projects .tf-dash-link')?.setAttribute('data-db-nav', projectsNav);
      const scoreNav = canRating ? 'rating-report' : 'my';
      root.querySelector('.tf-dash-score .tf-dash-link')?.setAttribute('data-db-nav', scoreNav);

      // AI insights / CTA
      const insights = [];
      if (overdueCount > 0) insights.push({ text: `${overdueCount} overdue task${overdueCount === 1 ? '' : 's'} need attention.`, nav: 'overdue', tone: 'warn' });
      if (pendingVerifs > 0) insights.push({ text: `${pendingVerifs} item${pendingVerifs === 1 ? '' : 's'} waiting for verification.`, nav: 'verifications', tone: 'info' });
      if (pendingLeavesCount > 0 && isAdmin) insights.push({ text: `${pendingLeavesCount} leave/cover item${pendingLeavesCount === 1 ? '' : 's'} pending.`, nav: 'leaveapprovals', tone: 'info' });
      if (openTickets > 0) insights.push({ text: `${openTickets} open ticket${openTickets === 1 ? '' : 's'}.`, nav: 'tickets-open', tone: 'info' });
      if (buddyCount > 0) insights.push({ text: `${buddyCount} buddy request${buddyCount === 1 ? '' : 's'} pending.`, nav: 'buddyrequests', tone: 'info' });
      if (!insights.length) insights.push({ text: 'No urgent blockers detected right now.', nav: 'my', tone: 'ok' });
      setHtml('dbAiInsights', insights.slice(0, 3).map((i) => `<button type="button" class="tf-dash-insight tf-dash-insight--${i.tone}" data-db-nav="${i.nav}">${esc(i.text)}</button>`).join(''));
      root.querySelectorAll('#dbAiInsights [data-db-nav]').forEach((el) => {
        el.addEventListener('click', () => switchView(el.getAttribute('data-db-nav')));
      });

      // Employee work report (office tasks + site evening DPR)
      const empById = new Map((state.master?.employees || []).map((e) => [String(e.id), e]));
      const workGroups = { Office: { label: 'Office employees', total: 0, done: 0, overdue: 0, active: 0 }, Site: { label: 'Site employees', total: 0, done: 0, overdue: 0, active: 0 } };
      const empWork = new Map();
      taskList.forEach((t) => {
        const uid = String(t.assigned_to_user?.id || t.assigned_to || '');
        const emp = uid ? empById.get(uid) : null;
        const empName = t.assigned_to_user?.full_name || emp?.full_name || emp?.name || (uid ? `Employee #${uid}` : 'Unassigned');
        const sites = emp ? parseEmployeeSites(emp) : [];
        const group = sites.length ? 'Site' : 'Office';
        const g = workGroups[group];
        g.total += 1;
        if (isDone(t)) g.done += 1;
        else if (isOverdue(t)) g.overdue += 1;
        else g.active += 1;
        const key = uid || `name:${empName.toLowerCase()}`;
        if (!empWork.has(key)) empWork.set(key, { name: empName, group, total: 0, done: 0, overdue: 0, active: 0 });
        const row = empWork.get(key);
        row.total += 1;
        if (isDone(t)) row.done += 1;
        else if (isOverdue(t)) row.overdue += 1;
        else row.active += 1;
      });

      const dprList = (Array.isArray(dprRows) ? dprRows : []).filter((r) => {
        const rt = String(r.report_type || r.type || '').toLowerCase();
        return rt.includes('evening');
      });
      const dprBySite = new Map();
      dprList.forEach((r) => {
        const site = nameOf(r.site || r.site_name || r.project || '');
        if (!site) return;
        const k = site.toLowerCase();
        const cur = dprBySite.get(k) || { site, count: 0, lastDate: '' };
        cur.count += 1;
        const d = String(r.date || r.created_at || '').slice(0,10);
        if (d && d > cur.lastDate) cur.lastDate = d;
        dprBySite.set(k, cur);
      });
      const dprSummary = [...dprBySite.values()].sort((a,b) => b.count - a.count || a.site.localeCompare(b.site));
      const dprTotal = dprList.length;

      const office = workGroups.Office;
      const officePct = office.total ? Math.round((office.done / office.total) * 100) : 0;
      const topOffice = [...empWork.values()].filter((w) => w.group === 'Office')
        .sort((a, b) => b.total - a.total || b.overdue - a.overdue || a.name.localeCompare(b.name))
        .slice(0, 5);
      const officeRow = `<div class="tf-dash-report-row">
        <div class="tf-dash-report-top"><div class="tf-dash-report-name">Office employees</div><span class="tf-dash-report-badge">${officePct}% done</span></div>
        <div class="tf-dash-report-meta">${office.total} task${office.total === 1 ? '' : 's'} across assigned employees</div>
        <div class="tf-dash-report-stats">
          <span class="tf-dash-report-stat is-done">${office.done} done</span>
          <span class="tf-dash-report-stat">${office.active} active</span>
          <span class="tf-dash-report-stat${office.overdue ? ' is-overdue' : ''}">${office.overdue} overdue</span>
        </div>
        ${topOffice.length ? `<div class="tf-dash-report-stats" style="margin-top:8px">${topOffice.map((w) => `<span class="tf-dash-report-stat${w.overdue ? ' is-overdue' : ''}">${esc(w.name)} - ${w.total}</span>`).join('')}</div>` : ''}
      </div>`;
      const dprRow = `<div class="tf-dash-report-row">
        <div class="tf-dash-report-top"><div class="tf-dash-report-name">Site DPR activity</div><span class="tf-dash-report-badge">Evening DPR</span></div>
        <div class="tf-dash-report-meta">${dprTotal} evening DPR entr${dprTotal === 1 ? 'y' : 'ies'} from ${esc(rangeFrom)} to ${esc(rangeTo)}${dprSummary.length ? ` across ${dprSummary.length} site${dprSummary.length === 1 ? '' : 's'}` : ''}</div>
        <div class="tf-dash-report-stats">${dprSummary.length ? dprSummary.map((s) => `<span class="tf-dash-report-stat is-info">${esc(s.site)} - ${s.count}</span>`).join('') : `<span class="tf-dash-report-stat">No evening DPR entries found</span>`}</div>
      </div>`;
      setHtml('dbWorkReport', officeRow + dprRow);

      // ── Team availability card ──────────────────────────────────────────────
      const availCard = document.getElementById('dbAvailCard');
      if (availCard && isAdmin) {
        availCard.hidden = false;
        const availRows = Array.isArray(freeStatusRows) ? [...freeStatusRows] : [];
        let availabilityError = freeStatusRows?.error ||
          (!Array.isArray(freeStatusRows) ? 'The availability response was invalid.' : '');
        const getAvailGroups = () => ({
          free: availRows.filter((e) => e.status === 'free'),
          soon: availRows.filter((e) => e.status === 'soon'),
          busy: availRows.filter((e) => e.status === 'busy'),
        });
        let { free: freeList, soon: soonList, busy: busyList } = getAvailGroups();
        const updateAvailMeta = () => {
          setText('dbAvailMeta', `${freeList.length + soonList.length} of ${availRows.length} available`);
          document.querySelectorAll('#dbAvailTabs .tf-dash-avail-tab').forEach((btn) => {
            const count = btn.querySelector('.tf-dash-avail-tab-count');
            if (!count) return;
            count.textContent = String(
              btn.dataset.tab === 'free' ? freeList.length
                : btn.dataset.tab === 'soon' ? soonList.length
                  : btn.dataset.tab === 'busy' ? busyList.length
                    : availRows.length
            );
          });
        };
        updateAvailMeta();

        // Default to 'free' if anyone is free, else 'soon', else 'busy' if anyone busy, else 'all'
        let _availTab = freeList.length > 0 ? 'free' : soonList.length > 0 ? 'soon' : busyList.length > 0 ? 'busy' : 'all';

        const refreshAvailability = async () => {
          setHtml('dbAvailGrid', `<div class="tf-dash-skel-row"><div class="tf-dash-skel tf-dash-skel-line w60" style="margin:0;flex:1"></div><div class="tf-dash-skel tf-dash-skel-pill"></div></div>`);
          try {
            const rows = await api('/employees/free-status');
            if (!Array.isArray(rows)) throw new Error('The availability response was invalid.');
            availRows.splice(0, availRows.length, ...rows);
            availabilityError = '';
            ({ free: freeList, soon: soonList, busy: busyList } = getAvailGroups());
            updateAvailMeta();
            renderAvailGrid(_availTab);
          } catch (err) {
            availabilityError = err?.message || 'Could not refresh availability.';
            renderAvailGrid(_availTab);
          }
        };
        const bindAvailRefresh = () => {
          document.getElementById('dbAvailRefreshBtn')?.addEventListener('click', refreshAvailability);
        };

        const renderAvailGrid = (tab) => {
          _availTab = tab;
          document.querySelectorAll('#dbAvailTabs .tf-dash-avail-tab').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.tab === tab);
          });

          if (availabilityError) {
            setHtml('dbAvailGrid', `<div class="tf-dash-empty">${esc(availabilityError)}<div style="margin-top:8px"><button type="button" class="tf-dash-avail-refresh" id="dbAvailRefreshBtn">↻ Retry</button></div></div>`);
            bindAvailRefresh();
            return;
          }

          let visible = availRows;
          if (tab === 'free')  visible = freeList;
          else if (tab === 'soon')  visible = soonList;
          else if (tab === 'busy')  visible = busyList;

          if (!visible.length) {
            const emptyMsg = !availRows.length ? 'No team members found.'
              : tab === 'free' ? 'No one is free right now.'
              : tab === 'soon' ? 'No one is free within the next hour.'
              : tab === 'busy' ? 'Everyone is free — no one is busy!'
              : 'No team members found.';
            setHtml('dbAvailGrid', `<div class="tf-dash-empty">${emptyMsg}</div>`);
            return;
          }

          const pillHtml = (e) => {
            const cls = e.status === 'free' ? 'is-free' : e.status === 'soon' ? 'is-soon' : 'is-busy';
            const sub = [e.department, e.designation].filter(Boolean).join(' · ') || 'Office';
            const taskNote = e.open_task_count > 0
              ? `${e.open_task_count} task${e.open_task_count === 1 ? '' : 's'}`
              : '';
            const subLine = taskNote ? `${esc(sub)} &nbsp;·&nbsp; ${esc(taskNote)}` : esc(sub);
            return `<div class="tf-dash-avail-pill ${cls}">
              <span class="tf-dash-avail-dot"></span>
              <div class="tf-dash-avail-info">
                <div class="tf-dash-avail-name">${esc(e.full_name)}</div>
                <div class="tf-dash-avail-sub">${subLine}</div>
              </div>
              <span class="tf-dash-avail-badge">${esc(e.next_free_label)}</span>
            </div>`;
          };

          setHtml('dbAvailGrid', visible.map(pillHtml).join('') +
            `<div class="tf-dash-avail-footer">
              <span>As of ${new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>
              <button type="button" class="tf-dash-avail-refresh" id="dbAvailRefreshBtn">↻ Refresh</button>
            </div>`
          );
          bindAvailRefresh();
        };

        // 4 tabs only: Free now | Free in <1h | Busy | All
        const tabsHtml = `<button class="tf-dash-avail-tab${_availTab === 'free' ? ' active' : ''}" data-tab="free">
            Free now <span class="tf-dash-avail-tab-count">${freeList.length}</span>
          </button>
          <button class="tf-dash-avail-tab${_availTab === 'soon' ? ' active' : ''}" data-tab="soon">
            Free in &lt;1h <span class="tf-dash-avail-tab-count">${soonList.length}</span>
          </button>
          <button class="tf-dash-avail-tab${_availTab === 'busy' ? ' active' : ''}" data-tab="busy">
            Busy <span class="tf-dash-avail-tab-count">${busyList.length}</span>
          </button>
          <button class="tf-dash-avail-tab${_availTab === 'all' ? ' active' : ''}" data-tab="all">
            All <span class="tf-dash-avail-tab-count">${availRows.length}</span>
          </button>`;
        setHtml('dbAvailTabs', tabsHtml);

        availCard.querySelectorAll('.tf-dash-avail-tab').forEach((btn) => {
          btn.addEventListener('click', () => renderAvailGrid(btn.dataset.tab));
        });

        renderAvailGrid(_availTab);
      }

      const cta = overdueCount > 0
        ? { title: 'Overdue work needs attention', text: `You have ${overdueCount} overdue item${overdueCount === 1 ? '' : 's'}. Review and reschedule or complete them.`, btn: 'Open overdue', nav: 'overdue' }
        : pendingVerifs > 0
          ? { title: 'Verification queue is active', text: `${pendingVerifs} task${pendingVerifs === 1 ? '' : 's'} waiting for verification.`, btn: 'Open verifications', nav: 'verifications' }
          : pendingLeavesCount > 0 && isAdmin
            ? { title: 'Leave approvals pending', text: `${pendingLeavesCount} leave/cover item${pendingLeavesCount === 1 ? '' : 's'} need review.`, btn: 'Open approvals', nav: 'leaveapprovals' }
            : openTickets > 0
              ? { title: 'Open tickets need review', text: `${openTickets} ticket${openTickets === 1 ? '' : 's'} are currently open.`, btn: 'Open tickets', nav: 'tickets-open' }
              : { title: 'Everything is on track', text: `No urgent items right now. ${myRecurringPending ? `${myRecurringPending} recurring item${myRecurringPending === 1 ? '' : 's'} pending today.` : 'You can focus on planned work.'}`, btn: 'Open my tasks', nav: 'my' };
      setText('dbCtaTitle', cta.title);
      setText('dbCtaText', cta.text);
      const ctaBtn = document.getElementById('dbCtaBtn');
      if (ctaBtn) { ctaBtn.textContent = cta.btn; ctaBtn.setAttribute('data-db-nav', cta.nav); }

      setText('dbAiGreeting', `You have ${pendingCount + inProgressCount} active task${(pendingCount + inProgressCount) === 1 ? '' : 's'}, ${overdueCount} overdue, and ${pendingVerifs} pending verification${pendingVerifs === 1 ? '' : 's'}.`);
      } catch (err) {
        console.error('loadDashboard failed', err);
        setText('dbSub', 'Could not load dashboard data. Please refresh.');
        setHtml('dbProjects', '<div class="tf-dash-empty">Could not load projects.</div>');
        setHtml('dbProgress', '<div class="tf-dash-empty">Could not load progress.</div>');
        setHtml('dbHeatmap', '<div class="tf-dash-empty">Could not load activity.</div>');
        setText('dbScoreNote', 'Could not load report.');
      }
    }

    async function loadTimeDashboard(opts = {}) {
      const body = document.getElementById('tdBody');
      fillTdDateDefaults();
      const fromVal = document.getElementById('tdFrom')?.value || '';
      const toVal = document.getElementById('tdTo')?.value || '';
      if (!body) return;
      if (!fromVal || !toVal) {
        body.innerHTML = '<div class="empty-state">Pick the From and To dates</div>';
        return;
      }
      if (fromVal > toVal) {
        body.innerHTML = '<div class="empty-state">From date must be on or before To date</div>';
        return;
      }
      try {
        let data = opts.fromCache ? _tdLastData : null;
        if (!data) {
          if (!opts.quiet) body.innerHTML = '<div class="empty-state">Building Work &amp; Verification Dashboard…</div>';
          data = await api(`/tasks/report?range=custom&from=${encodeURIComponent(fromVal)}&to=${encodeURIComponent(toVal)}`);
        }
        _tdLastData = data;
        const allEmps = data.report || [];
        fillTdFilters(allEmps);
        let dash = data.dashboard;
        if (!dash) {
          body.innerHTML = '<div class="empty-state">Dashboard data unavailable — refresh after deploy</div>';
          return;
        }
        dash = filterDashboardData(dash, allEmps);
        _tdDash = dash;
        _tdMeta = { from: data.from, to: data.to };
        if (!(dash.summary?.total_tasks) && !(dash.by_employee || []).length) {
          body.innerHTML = '<div class="empty-state">No tasks in this range</div>';
          return;
        }
        body.innerHTML = renderWorkVerificationDashboard(dash, { from: data.from, to: data.to });
      } catch (err) {
        body.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
      }
    }

    document.getElementById('tdGenBtn')?.addEventListener('click', () => loadTimeDashboard());
    // Changing either date reloads the dashboard for the new range
    ['tdFrom', 'tdTo'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', () => {
        const deptSel = document.getElementById('tdDept');
        if (deptSel) delete deptSel.dataset.filled;
        loadTimeDashboard();
      });
    });
    document.getElementById('tdPerson')?.addEventListener('change', () => loadTimeDashboard({ fromCache: true, quiet: true }));
    document.getElementById('tdDept')?.addEventListener('change', () => loadTimeDashboard({ fromCache: true, quiet: true }));
    document.getElementById('tdCsvBtn')?.addEventListener('click', () => downloadTimeCsv(_tdLastData));
    document.getElementById('tdPdfBtn')?.addEventListener('click', () => printWorkDashboardPdf());
    // Project rows in the Work By Employee cards open the task-wise time popup
    document.getElementById('tdBody')?.addEventListener('click', (e) => {
      const row = e.target.closest?.('.wvd-proj-clickable');
      if (row) openEmpProjectPopupFromRow(row);
    });
    document.getElementById('tdBody')?.addEventListener('keydown', (e) => {
      const row = e.target.closest?.('.wvd-proj-clickable');
      if (!row || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      openEmpProjectPopupFromRow(row);
    });

    // ─── Emp Delay Report (Task Delay Report sheet format) ─────────────────────
    let _drLast = null;
    let _drEmpFilled = false;

    /** Show a task-detail popup from any of the three report tables.
     *  `fields` is an array of {label, value, cls?} objects. */
    function showDrPopup(description, fields) {
      const existing = document.getElementById('drTaskPopup');
      if (existing) existing.remove();

      const fieldsHtml = fields.map((f) =>
        `<div class="dr-popup-field">
          <span class="dr-popup-label">${escapeHtml(f.label)}</span>
          <span class="dr-popup-value${f.cls ? ' ' + escapeHtml(f.cls) : ''}">${escapeHtml(String(f.value || '—'))}</span>
        </div>`
      ).join('');

      const el = document.createElement('div');
      el.id = 'drTaskPopup';
      el.className = 'dr-popup-backdrop';
      el.innerHTML = `
        <div class="dr-popup" role="dialog" aria-modal="true" aria-label="Task details">
          <div class="dr-popup-header">
            <h3>Task Details</h3>
            <button class="dr-popup-close" aria-label="Close">✕</button>
          </div>
          <div class="dr-popup-body">
            <div class="dr-popup-desc">${escapeHtml(description || '—')}</div>
            <div class="dr-popup-grid">${fieldsHtml}</div>
          </div>
        </div>`;

      // close on backdrop click
      el.addEventListener('click', (e) => { if (e.target === el) el.remove(); });
      el.querySelector('.dr-popup-close').addEventListener('click', () => el.remove());
      // close on Escape
      const onKey = (e) => { if (e.key === 'Escape') { el.remove(); document.removeEventListener('keydown', onKey); } };
      document.addEventListener('keydown', onKey);
      document.body.appendChild(el);
    }

    function renderDelayReportTable(data) {
      const rows = data.rows || [];
      const showEmp = !document.getElementById('drEmployee')?.value;
      const s = data.summary || {};
      const headEmp = showEmp ? '<th>Employee</th>' : '';
      const colSpan = showEmp ? 17 : 16;
      const body = rows.map((r, i) => {
        const statusClass =
          r.status === 'Delayed' ? 'dr-delayed' : r.status === 'On Time' ? 'dr-ontime' : 'dr-na';
        const vStatusClass =
          r.verify_status === 'Delayed' || r.verify_status === 'Overdue'
            ? 'dr-delayed'
            : r.verify_status === 'On Time'
              ? 'dr-ontime'
              : 'dr-na';
        const empTd = showEmp ? `<td>${escapeHtml(r.employee)}</td>` : '';
        const planNote = r.change_counts_label
          ? `<div class="dr-plan-note">${escapeHtml(r.change_counts_label)}</div>`
          : '';
        return `<tr class="${i % 2 === 0 ? 'dr-alt' : ''}" data-idx="${i}">
          <td class="dr-c">${r.sr ?? '—'}</td>
          ${empTd}
          <td>${escapeHtml(r.project)}${planNote}</td>
          <td class="dr-desc"><div class="dr-desc-clamp">${escapeHtml(r.description || '—')}</div></td>
          <td>${escapeHtml(r.assigned_label)}</td>
          <td>${escapeHtml(r.accepted_label)}</td>
          <td class="dr-c">${escapeHtml(r.hours_label)}</td>
          <td class="dr-hold">${escapeHtml(r.hold_resume_label || '—')}</td>
          <td class="dr-c">${escapeHtml(r.total_hold_label || '—')}</td>
          <td>${escapeHtml(r.deadline_label)}</td>
          <td>${escapeHtml(r.submitted_label)}</td>
          <td class="${statusClass}">${escapeHtml(r.status)}</td>
          <td>${escapeHtml(r.delay_label)}</td>
          <td>${escapeHtml(r.verify_started_label || '—')}</td>
          <td>${escapeHtml(r.verified_label || '—')}</td>
          <td class="${vStatusClass}">${escapeHtml(r.verify_status || '—')}</td>
          <td>${escapeHtml(r.verify_delay_label || '—')}</td>
        </tr>`;
      }).join('') || `<tr><td colspan="${colSpan}" class="empty-state">No tasks in this range</td></tr>`;

      const html = `<div class="dr-report" id="drReport">
        <h1 class="dr-title">Task Delay Report</h1>
        <p class="dr-sub">${escapeHtml(String(data.from || '').slice(0, 10))} → ${escapeHtml(String(data.to || '').slice(0, 10))}
          · ${s.total || 0} tasks · <span class="dr-delayed">${s.delayed || 0} delayed</span>
          · <span class="dr-ontime">${s.on_time || 0} on time</span>
          · ${s.na || 0} N/A
          · Verify delayed: <span class="dr-delayed">${rows.filter((r) => r.verify_status === 'Delayed' || r.verify_status === 'Overdue').length}</span></p>
        <div class="dr-table-wrap">
          <table class="dr-table">
            <thead><tr>
              <th>SR</th>${headEmp}<th>Project</th><th>Task description</th><th>Timestamp (Assigned)</th>
              <th>Emp Acceptance Time</th><th>Hrs to Complete</th><th>Hold / Resume</th>
              <th>Total Hold</th><th>Due</th>
              <th>Sent for verification</th><th>Work status</th><th>Work delay</th>
              <th>Start Verification</th><th>Verified</th><th>Verify status</th><th>Verify delay</th>
            </tr></thead>
            <tbody>${body}</tbody>
          </table>
        </div>
      </div>`;

      // Wire row click after injecting into DOM (caller sets innerHTML first)
      setTimeout(() => {
        document.getElementById('drReport')?.querySelector('tbody')?.addEventListener('click', (e) => {
          const tr = e.target.closest('tr[data-idx]');
          if (!tr) return;
          const r = rows[+tr.dataset.idx];
          if (!r) return;
          const fields = [];
          if (showEmp) fields.push({ label: 'Employee', value: r.employee });
          fields.push(
            { label: 'Project', value: r.project },
            { label: 'Timestamp (Assigned)', value: r.assigned_label },
            { label: 'Emp Acceptance Time', value: r.accepted_label },
            { label: 'Original Due Date', value: r.original_target_date || '—' },
            { label: 'Rescheduled To', value: (r.rescheduled_to_dates || []).join(', ') || '—' },
            { label: 'Updation Count', value: r.updation_count ?? 0 },
            { label: 'Correction Count', value: r.correction_count ?? 0 },
            { label: 'Reschedule Count', value: r.reschedule_count ?? 0 },
            { label: 'Extended Count', value: r.extended_count ?? 0 },
            { label: 'Hrs to Complete', value: r.hours_label },
            { label: 'Total Assigned Hours', value: formatFmsHoursAndMinutes(r.total_hours_to_complete) },
            { label: 'Employee Hours Taken', value: formatFmsHoursAndMinutes(r.employee_hours_taken) },
            { label: 'Hold / Resume', value: r.hold_resume_label },
            { label: 'Total Hold', value: r.total_hold_label },
            { label: 'Due', value: r.deadline_label },
            { label: 'Sent for Verification', value: r.submitted_label },
            { label: 'Work Status', value: r.status, cls: r.status === 'Delayed' ? 'dr-delayed' : r.status === 'On Time' ? 'dr-ontime' : '' },
            { label: 'Work Delay', value: r.delay_label },
            { label: 'Start Verification', value: r.verify_started_label },
            { label: 'Verified', value: r.verified_label },
            { label: 'Verify Status', value: r.verify_status, cls: (r.verify_status === 'Delayed' || r.verify_status === 'Overdue') ? 'dr-delayed' : r.verify_status === 'On Time' ? 'dr-ontime' : '' },
            { label: 'Verify Delay', value: r.verify_delay_label },
          );
          showDrPopup(r.description, fields);
        });
      }, 0);

      return html;
    }

    async function fillDelayEmployees() {
      const sel = document.getElementById('drEmployee');
      if (!sel || _drEmpFilled) return;
      try {
        const list = await api('/delay-report/employees');
        const prev = sel.value;
        sel.innerHTML = '<option value="">All employees</option>' +
          (list || []).map((e) => `<option value="${escapeHtml(String(e.id))}">${escapeHtml(e.full_name)}</option>`).join('');
        if ([...sel.options].some((o) => o.value === prev)) sel.value = prev;
        _drEmpFilled = true;
      } catch (_) { /* ignore */ }
    }

    async function loadDelayReport() {
      const body = document.getElementById('drBody');
      if (!body) return;
      await fillDelayEmployees();
      const range = document.getElementById('drRange')?.value || 'month';
      const emp = document.getElementById('drEmployee')?.value || '';
      body.innerHTML = '<div class="empty-state">Loading Task Delay Report…</div>';
      try {
        const qs = new URLSearchParams({ range });
        if (emp) qs.set('employee_id', emp);
        const data = await api(`/delay-report?${qs}`);
        _drLast = data;
        body.innerHTML = renderDelayReportTable(data);
      } catch (err) {
        body.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
      }
    }

    // ─── Emp Report (custom date range + status + early/delay d h m) ───────────
    let _erLast = null;
    let _erEmpFilled = false;

    function erDefaultDates() {
      const now = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const y = now.getFullYear();
      const m = now.getMonth();
      const from = `${y}-${pad(m + 1)}-01`;
      const to = `${y}-${pad(m + 1)}-${pad(now.getDate())}`;
      const fromEl = document.getElementById('erFrom');
      const toEl = document.getElementById('erTo');
      if (fromEl && !fromEl.value) fromEl.value = from;
      if (toEl && !toEl.value) toEl.value = to;
    }

    async function fillEmpReportEmployees() {
      const sel = document.getElementById('erEmployee');
      if (!sel || _erEmpFilled) return;
      try {
        const list = await api('/delay-report/emp/employees');
        const prev = sel.value;
        sel.innerHTML = '<option value="">All employees</option>' +
          (list || []).map((e) => `<option value="${escapeHtml(String(e.id))}">${escapeHtml(e.full_name)}</option>`).join('');
        if ([...sel.options].some((o) => o.value === prev)) sel.value = prev;
        _erEmpFilled = true;
      } catch (_) { /* ignore */ }
    }

    function empReportDeadlineLabel(row) {
      return String(row.deadline_label || '');
    }

    function empReportHoldResumeLabel(value) {
      return String(value || '—').replace(
        /(-?\d+(?:\.\d+)?)h(?=\s+left\b)/g,
        (_, rawHours) => formatFmsHoursAndMinutes(Number(rawHours)),
      );
    }

    function empReportChangeCountLabel(row) {
      return [
        ['reschedule_count', 'Reschedule'],
        ['updation_count', 'Updation'],
        ['correction_count', 'Correction'],
        ['extended_count', 'Extended'],
      ]
        .filter(([key]) => Number(row[key]) > 0)
        .map(([key, label]) => `${label} x${Number(row[key])}`)
        .join(' · ');
    }

    function renderEmpReportTable(data) {
      const rows = data.rows || [];
      const showEmp = !document.getElementById('erEmployee')?.value;
      const s = data.summary || {};
      const headEmp = showEmp ? '<th>Employee</th>' : '';
      const colSpan = showEmp ? 15 : 14;
      const body = rows.map((r, i) => {
        const statusClass =
          r.status === 'Delayed' ? 'dr-delayed' : r.status === 'On Time' ? 'dr-ontime' : 'dr-na';
        const empTd = showEmp ? `<td>${escapeHtml(r.employee)}</td>` : '';
        const changeCounts = r.change_counts_label || empReportChangeCountLabel(r);
        const planNote = changeCounts
          ? `<div class="dr-plan-note">${escapeHtml(changeCounts)}</div>`
          : '';
        return `<tr class="${i % 2 === 0 ? 'dr-alt' : ''}" data-idx="${i}">
          <td class="dr-c">${r.sr ?? '—'}</td>
          ${empTd}
          <td>${escapeHtml(r.project)}${planNote}</td>
          <td class="dr-desc"><div class="dr-desc-clamp">${escapeHtml(r.description || '—')}</div></td>
          <td>${escapeHtml(r.assigned_label)}</td>
          <td>${escapeHtml(r.accepted_label)}</td>
          <td class="dr-c">${escapeHtml(r.hours_label)}</td>
          <td class="dr-hold">${escapeHtml(r.hold_resume_label || '—')}</td>
          <td class="dr-c">${escapeHtml(r.total_hold_label || '—')}</td>
          <td>${escapeHtml(empReportDeadlineLabel(r))}</td>
          <td class="dr-c">${escapeHtml(formatFmsHoursAndMinutes(r.employee_hours_taken ?? 0))}</td>
          <td>${escapeHtml(r.submitted_label || '—')}</td>
          <td class="${statusClass}">${escapeHtml(r.status)}</td>
          <td>${escapeHtml(r.timing_label || '—')}</td>
          <td class="dr-c" style="color:#f5a623;white-space:nowrap">${r.rating != null ? ratingStarsHtml(r.rating) : '—'}</td>
        </tr>`;
      }).join('') || `<tr><td colspan="${colSpan}" class="empty-state">No tasks in this range</td></tr>`;

      const html = `<div class="dr-report" id="erReport">
        <h1 class="dr-title">Emp Report</h1>
        <p class="dr-sub">${escapeHtml(String(data.from || '').slice(0, 10))} → ${escapeHtml(String(data.to || '').slice(0, 10))}
          · ${s.total || 0} tasks · <span class="dr-delayed">${s.delayed || 0} delayed</span>
          · <span class="dr-ontime">${s.on_time || 0} on time</span>
          · ${s.na || 0} N/A</p>
        <div class="dr-table-wrap">
          <table class="dr-table">
            <thead><tr>
              <th>SR</th>${headEmp}<th>Project</th><th>Task description</th><th>Timestamp (Assigned)</th>
              <th>Emp Acceptance Time</th><th>Hrs to Complete</th><th>Hold / Resume</th>
              <th>Total Hold</th><th>Due</th><th>Hours Taken</th><th>Submitted</th><th>Status</th>
              <th>Early / Delay (d h m)</th><th>Rating</th>
            </tr></thead>
            <tbody>${body}</tbody>
          </table>
        </div>
      </div>`;

      setTimeout(() => {
        document.getElementById('erReport')?.querySelector('tbody')?.addEventListener('click', (e) => {
          const tr = e.target.closest('tr[data-idx]');
          if (!tr) return;
          const r = rows[+tr.dataset.idx];
          if (!r) return;
          const fields = [];
          if (showEmp) fields.push({ label: 'Employee', value: r.employee });
          fields.push(
            { label: 'Project', value: r.project },
            { label: 'Timestamp (Assigned)', value: r.assigned_label },
            { label: 'Emp Acceptance Time', value: r.accepted_label },
            { label: 'Original Due Date', value: r.original_target_date || '—' },
            { label: 'Rescheduled To', value: (r.rescheduled_to_dates || []).join(', ') || '—' },
            { label: 'Updation Count', value: r.updation_count ?? 0 },
            { label: 'Correction Count', value: r.correction_count ?? 0 },
            { label: 'Reschedule Count', value: r.reschedule_count ?? 0 },
            { label: 'Extended Count', value: r.extended_count ?? 0 },
            { label: 'Hrs to Complete', value: r.hours_label },
            { label: 'Total Assigned Hours', value: formatFmsHoursAndMinutes(r.total_hours_to_complete) },
            { label: 'Hold / Resume', value: r.hold_resume_label },
            { label: 'Total Hold', value: r.total_hold_label },
            { label: 'Due', value: empReportDeadlineLabel(r) },
            { label: 'Hours Taken', value: formatFmsHoursAndMinutes(r.employee_hours_taken ?? 0) },
            { label: 'Submitted', value: r.submitted_label },
            { label: 'Status', value: r.status, cls: r.status === 'Delayed' ? 'dr-delayed' : r.status === 'On Time' ? 'dr-ontime' : '' },
            { label: 'Early / Delay', value: r.timing_label },
            { label: 'Rating', value: r.rating != null ? ratingStarsText(r.rating) : '—' },
          );
          showDrPopup(r.description, fields);
        });
      }, 0);

      return html;
    }

    // ─── Rating Report (verifier ratings per employee) ─────────────────────────
    let _rrLast = null;
    let _rrEmpFilled = false;

    async function fillRatingReportEmployees() {
      const sel = document.getElementById('rrEmployee');
      if (!sel || _rrEmpFilled) return;
      try {
        const list = await api('/rating-report/employees');
        sel.innerHTML = '<option value="">All employees</option>' +
          (list || []).map((e) => `<option value="${escapeHtml(String(e.id))}">${escapeHtml(e.full_name)}</option>`).join('');
        _rrEmpFilled = true;
      } catch (_) { /* ignore */ }
    }

    function renderRatingReport(data) {
      const s = data.summary || {};
      const qs = data.questions || [];
      const fmt = (v) => (v == null ? '—' : Number(v).toFixed(1));
      const cards = `<div style="display:flex;gap:10px;flex-wrap:wrap;margin:10px 0">
        <div class="mis-card"><strong>${s.total || 0}</strong><br><small>Tasks rated</small></div>
        <div class="mis-card"><strong>${fmt(s.avg_rating)} ★</strong><br><small>Average rating</small></div>
        <div class="mis-card"><strong>${s.low_ratings || 0}</strong><br><small>Low (1-2★)</small></div>
      </div>`;
      if (!s.total) return `${cards}<div class="empty-state">No rated tasks in this range.</div>`;
      const empRows = (data.employees || []).map((e, i) => `<tr>
        <td>${i + 1}</td><td><strong>${escapeHtml(e.employee)}</strong></td><td>${e.tasks_rated}</td>
        <td style="color:#f5a623;white-space:nowrap">${ratingStarsText(Math.round(e.avg_rating || 0))} ${fmt(e.avg_rating)}</td>
        ${qs.map((q) => `<td>${fmt(e.answers_avg?.[q.key])}</td>`).join('')}
        <td>${e.low_ratings}</td></tr>`).join('');
      const taskRows = (data.rows || []).map((r) => `<tr>
        <td>${r.sr}</td><td>${escapeHtml(r.employee)}</td><td>${escapeHtml(r.project)}</td>
        <td>${escapeHtml(r.description)}</td>
        <td style="color:#f5a623;white-space:nowrap">${ratingStarsText(r.rating)}</td>
        <td>${escapeHtml(r.feedback || '—')}</td><td>${escapeHtml(r.verifier)}</td>
        <td>${escapeHtml(String(r.rated_at || '').slice(0, 10))}</td></tr>`).join('');
      return `${cards}
        <h3 style="margin:14px 0 6px">Employee-wise average</h3>
        <div class="table-wrap" style="overflow-x:auto"><table class="data-table"><thead><tr>
          <th>#</th><th>Employee</th><th>Tasks</th><th>Avg</th>${qs.map((q) => `<th>${escapeHtml(q.label)}</th>`).join('')}<th>Low</th>
        </tr></thead><tbody>${empRows}</tbody></table></div>
        <h3 style="margin:18px 0 6px">Task-wise ratings</h3>
        <div class="table-wrap" style="overflow-x:auto"><table class="data-table"><thead><tr>
          <th>#</th><th>Employee</th><th>Project</th><th>Task</th><th>Rating</th><th>Feedback</th><th>Verifier</th><th>Date</th>
        </tr></thead><tbody>${taskRows}</tbody></table></div>`;
    }

    async function loadRatingReport() {
      const body = document.getElementById('rrBody');
      if (!body) return;
      const pad = (n) => String(n).padStart(2, '0');
      const now = new Date();
      const fromEl = document.getElementById('rrFrom');
      const toEl = document.getElementById('rrTo');
      if (fromEl && !fromEl.value) fromEl.value = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`;
      if (toEl && !toEl.value) toEl.value = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
      await fillRatingReportEmployees();
      const from = fromEl?.value || '';
      const to = toEl?.value || '';
      const emp = document.getElementById('rrEmployee')?.value || '';
      if (!from || !to) { body.innerHTML = '<div class="empty-state">Select From and To dates</div>'; return; }
      body.innerHTML = '<div class="empty-state">Loading Rating Report…</div>';
      try {
        const qs = new URLSearchParams({ from, to });
        if (emp) qs.set('employee_id', emp);
        const data = await api(`/rating-report?${qs}`);
        _rrLast = data;
        body.innerHTML = renderRatingReport(data);
      } catch (err) {
        body.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
      }
    }

    let taskDeliverablesCache = [];
    let taskDeliverablesCatalog = [];
    let allSitesTaskDeliverablesCache = [];
    let appliedTaskDeliverablesPeriod = '';
    let taskDeliverablesReportRequest = 0;

    function taskDeliverableFrequencyLabel(deliverable) {
      const frequency = String(deliverable.frequency || 'Not set');
      const days = String(deliverable.frequency_days || '');
      if (frequency === 'Weekly') {
        const schedule = days.match(/^days:([0-6](?:,[0-6])*)[;]interval:(\d+)$/);
        if (schedule) {
          const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
          return `Weekly (${schedule[1].split(',').map((day) => names[Number(day)]).join(', ')}; every ${schedule[2]} days)`;
        }
        const interval = days.match(/^every:(\d+)$/);
        if (interval) return `Every ${interval[1]} days`;
        if (days) {
          const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
          const labels = days.split(',').map(Number).filter((day) => day >= 0 && day <= 6).map((day) => names[day]);
          if (labels.length) return `Every ${labels.join(', ')}`;
        }
      }
      if (frequency === 'Monthly' && days) return `Monthly (${days})`;
      if (frequency === 'After every N months' && days) return `Every ${days} month${days === '1' ? '' : 's'}`;
      return frequency;
    }

    function renderTaskDeliverables(sites) {
      if (!sites.length) return '<div class="empty-state">No sites are available.</div>';
      const rows = sites.map((site) => {
        const names = (site.deliverables || []).map((deliverable) => escapeHtml(deliverable.name)).join(', ');
        return `<tr>
          <td><strong>${escapeHtml(site.name)}</strong></td>
          <td>${site.deliverables?.length || 0}</td>
          <td>${names || '<span class="task-deliverables-muted">No deliverables assigned</span>'}</td>
          <td class="task-deliverables-actions">
            <button type="button" class="ghost-btn task-deliverables-action" data-task-deliverables-action="open" data-site-id="${escapeHtml(site.id)}">Open</button>
            <button type="button" class="primary-btn primary-btn-inline task-deliverables-action" data-task-deliverables-action="download" data-site-id="${escapeHtml(site.id)}">Download PDF</button>
          </td>
        </tr>`;
      }).join('');
      return `<div class="task-deliverables-table-wrap">
        <table class="data-table task-deliverables-table">
          <thead><tr><th>Site / Project</th><th>Assigned deliverables</th><th>Deliverable list</th><th>Report</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
    }

    function renderAllSitesTaskDeliverablesPreview(matrix) {
      const widths = [220, 145, 230, ...matrix.columns.map(() => 125)];
      const columnWidths = widths.map((width) => `<col style="width:${width}px">`).join('');
      const frequencyCells = matrix.columns.map((column) =>
        `<th title="${escapeHtml(column.frequencyNote || '')}">${escapeHtml(column.frequency)}</th>`
      ).join('');
      const siteRows = matrix.rows.map((row) => `
        <tr>
          <td class="task-deliverables-preview-site">${escapeHtml(row.projectName)}</td>
          <td>${escapeHtml(row.teamLeader)}</td>
          <td>${escapeHtml(row.responsiblePerson)}</td>
          ${row.statuses.map((status) =>
            `<td class="task-deliverables-preview-status is-${status.value.toLowerCase()}">${escapeHtml(status.label)}</td>`
          ).join('')}
        </tr>
      `).join('');
      const emptyRow = matrix.rows.length
        ? ''
        : `<tr><td class="task-deliverables-preview-empty" colspan="${matrix.totalColumns}">No sites are available for this report period.</td></tr>`;
      return `<div class="task-deliverables-excel-wrap">
        <table class="task-deliverables-excel-preview">
          <colgroup>${columnWidths}</colgroup>
          <thead>
            <tr class="task-deliverables-excel-title"><th colspan="${matrix.totalColumns}">DIP PROJECTS</th></tr>
            <tr class="task-deliverables-excel-subtitle"><th colspan="${matrix.totalColumns}">MASTER DELIVERABLE REPORT TO CLIENT</th></tr>
            <tr class="task-deliverables-excel-date">
              <th colspan="3">${escapeHtml(matrix.dateText)}</th>
              ${matrix.columns.length ? `<th colspan="${matrix.columns.length}"></th>` : ''}
            </tr>
            <tr class="task-deliverables-excel-headings">${matrix.headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('')}</tr>
            <tr class="task-deliverables-excel-frequency">
              <th>FREQUENCY</th><th></th><th></th>${frequencyCells}
            </tr>
          </thead>
          <tbody>${siteRows}${emptyRow}</tbody>
        </table>
      </div>`;
    }

    function initTaskDeliverablesPeriodFilters() {
      const monthSelect = document.getElementById('taskDeliverablesMonth');
      const yearSelect = document.getElementById('taskDeliverablesYear');
      if (!monthSelect || !yearSelect || monthSelect.options.length) return;

      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: 'numeric',
      }).formatToParts(new Date());
      const currentMonth = Number(parts.find((part) => part.type === 'month')?.value || 1);
      const currentYear = Number(parts.find((part) => part.type === 'year')?.value || new Date().getFullYear());
      const monthNames = [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December',
      ];
      monthSelect.innerHTML = monthNames.map((name, index) =>
        `<option value="${index + 1}">${name}</option>`
      ).join('');
      yearSelect.innerHTML = Array.from({ length: 11 }, (_, index) => currentYear - index)
        .map((year) => `<option value="${year}">${year}</option>`)
        .join('');
      monthSelect.value = String(currentMonth);
      yearSelect.value = String(currentYear);
    }

    function selectedTaskDeliverablesPeriod() {
      return {
        month: document.getElementById('taskDeliverablesMonth')?.value || '',
        year: document.getElementById('taskDeliverablesYear')?.value || '',
      };
    }

    async function loadAllSitesTaskDeliverables() {
      const body = document.getElementById('taskDeliverablesAllPreview');
      const applyButton = document.getElementById('taskDeliverablesApplyFilter');
      const excelButton = document.getElementById('taskDeliverablesExcel');
      if (!body) return false;
      const { month, year } = selectedTaskDeliverablesPeriod();
      if (!month || !year) return false;
      const periodKey = `${year}-${String(month).padStart(2, '0')}`;
      const requestId = ++taskDeliverablesReportRequest;
      if (applyButton) applyButton.disabled = true;
      if (excelButton) excelButton.disabled = true;
      body.innerHTML = '<div class="empty-state">Loading all-sites deliverable report…</div>';

      try {
        const sites = await api(`/sites/task-deliverables?month=${encodeURIComponent(month)}&year=${encodeURIComponent(year)}`);
        if (requestId !== taskDeliverablesReportRequest) return false;
        allSitesTaskDeliverablesCache = Array.isArray(sites) ? sites : [];
        taskDeliverablesCache = allSitesTaskDeliverablesCache;
        const siteBody = document.getElementById('taskDeliverablesBody');
        if (siteBody) siteBody.innerHTML = renderTaskDeliverables(taskDeliverablesCache);
        const { buildTaskDeliverablesMatrix } = await import('./taskDeliverablesExcel.js');
        const periodLabel = `${new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(Number(year), Number(month) - 1, 1)))} ${year}`;
        const matrix = buildTaskDeliverablesMatrix(
          allSitesTaskDeliverablesCache,
          taskDeliverablesCatalog,
          taskDeliverableFrequencyLabel,
          new Date(),
          periodLabel,
        );
        body.innerHTML = renderAllSitesTaskDeliverablesPreview(matrix);
        appliedTaskDeliverablesPeriod = periodKey;
        if (excelButton) excelButton.disabled = false;
        return true;
      } catch (err) {
        if (requestId === taskDeliverablesReportRequest) {
          body.innerHTML = `<div class="empty-state">${escapeHtml(err.message || 'Could not load the all-sites deliverable report.')}</div>`;
        }
        return false;
      } finally {
        if (requestId === taskDeliverablesReportRequest && applyButton) applyButton.disabled = false;
      }
    }

    async function loadTaskDeliverables() {
      const body = document.getElementById('taskDeliverablesBody');
      if (!body) return;
      const refreshButton = document.getElementById('taskDeliverablesRefresh');
      const excelButton = document.getElementById('taskDeliverablesExcel');
      if (refreshButton) refreshButton.disabled = true;
      if (excelButton) excelButton.disabled = true;
      initTaskDeliverablesPeriodFilters();
      body.innerHTML = '<div class="empty-state">Loading task deliverables…</div>';
      try {
        const [sites, catalog] = await Promise.all([
          (() => {
            const { month, year } = selectedTaskDeliverablesPeriod();
            return api(`/sites/task-deliverables?month=${encodeURIComponent(month)}&year=${encodeURIComponent(year)}`);
          })(),
          api('/sites/deliverables'),
        ]);
        taskDeliverablesCache = Array.isArray(sites) ? sites : [];
        taskDeliverablesCatalog = Array.isArray(catalog) ? catalog : [];
        body.innerHTML = renderTaskDeliverables(taskDeliverablesCache);
        await loadAllSitesTaskDeliverables();
      } catch (err) {
        body.innerHTML = `<div class="empty-state">${escapeHtml(err.message || 'Could not load task deliverables.')}</div>`;
      } finally {
        if (refreshButton) refreshButton.disabled = false;
      }
    }

    document.getElementById('taskDeliverablesRefresh')?.addEventListener('click', loadTaskDeliverables);
    document.getElementById('taskDeliverablesSiteTab')?.addEventListener('click', () => {
      document.getElementById('taskDeliverablesSiteTab')?.classList.add('is-active');
      document.getElementById('taskDeliverablesSiteTab')?.setAttribute('aria-selected', 'true');
      document.getElementById('taskDeliverablesSiteTab')?.removeAttribute('tabindex');
      document.getElementById('taskDeliverablesAllTab')?.classList.remove('is-active');
      document.getElementById('taskDeliverablesAllTab')?.setAttribute('aria-selected', 'false');
      document.getElementById('taskDeliverablesAllTab')?.setAttribute('tabindex', '-1');
      document.getElementById('taskDeliverablesSitePanel').hidden = false;
      document.getElementById('taskDeliverablesAllPanel').hidden = true;
    });
    document.getElementById('taskDeliverablesAllTab')?.addEventListener('click', () => {
      document.getElementById('taskDeliverablesAllTab')?.classList.add('is-active');
      document.getElementById('taskDeliverablesAllTab')?.setAttribute('aria-selected', 'true');
      document.getElementById('taskDeliverablesAllTab')?.removeAttribute('tabindex');
      document.getElementById('taskDeliverablesSiteTab')?.classList.remove('is-active');
      document.getElementById('taskDeliverablesSiteTab')?.setAttribute('aria-selected', 'false');
      document.getElementById('taskDeliverablesSiteTab')?.setAttribute('tabindex', '-1');
      document.getElementById('taskDeliverablesAllPanel').hidden = false;
      document.getElementById('taskDeliverablesSitePanel').hidden = true;
    });
    function invalidateTaskDeliverablesPeriod() {
      appliedTaskDeliverablesPeriod = '';
      taskDeliverablesReportRequest += 1;
      document.getElementById('taskDeliverablesApplyFilter').disabled = false;
      document.getElementById('taskDeliverablesExcel').disabled = true;
      document.getElementById('taskDeliverablesAllPreview').innerHTML =
        '<div class="empty-state">Apply the selected month and year to update the preview.</div>';
    }
    document.getElementById('taskDeliverablesMonth')?.addEventListener('change', invalidateTaskDeliverablesPeriod);
    document.getElementById('taskDeliverablesYear')?.addEventListener('change', invalidateTaskDeliverablesPeriod);
    document.getElementById('taskDeliverablesApplyFilter')?.addEventListener('click', loadAllSitesTaskDeliverables);
    document.getElementById('taskDeliverablesExcel')?.addEventListener('click', async (event) => {
      const button = event.currentTarget;
      const { month, year } = selectedTaskDeliverablesPeriod();
      const periodKey = `${year}-${String(month).padStart(2, '0')}`;
      if (periodKey !== appliedTaskDeliverablesPeriod) {
        return showToast('Apply the selected month and year before downloading.', 'error');
      }
      button.disabled = true;
      try {
        const { createTaskDeliverablesWorkbook } = await import('./taskDeliverablesExcel.js');
        const periodLabel = `${new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(Number(year), Number(month) - 1, 1)))} ${year}`;
        const workbook = await createTaskDeliverablesWorkbook(
          allSitesTaskDeliverablesCache,
          taskDeliverablesCatalog,
          taskDeliverableFrequencyLabel,
          new Date(),
          periodLabel,
        );
        const buffer = await workbook.xlsx.writeBuffer();
        const { saveAs } = await import('file-saver');
        saveAs(
          new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
          `task-deliverables-all-sites-${periodKey}.xlsx`,
        );
      } catch (err) {
        showToast(err.message || 'Could not export Task Deliverables to Excel.', 'error');
      } finally {
        button.disabled = false;
      }
    });
    document.getElementById('taskDeliverablesBody')?.addEventListener('click', async (event) => {
      const button = event.target.closest('button[data-task-deliverables-action]');
      if (!button) return;
      const site = taskDeliverablesCache.find((item) => item.id === button.dataset.siteId);
      if (!site) return showToast('Refresh the report and try again.', 'error');

      const action = button.dataset.taskDeliverablesAction;
      let previewWindow = null;
      if (action === 'open') {
        previewWindow = window.open('', '_blank');
        if (!previewWindow) return showToast('Allow pop-ups to open the deliverable PDF.', 'error');
        previewWindow.document.title = `${site.name} - Task Deliverables`;
        previewWindow.document.body.textContent = 'Preparing PDF…';
      }

      button.disabled = true;
      try {
        const { createTaskDeliverablesPdf } = await import('./taskDeliverablesPdf.js');
        const pdf = await createTaskDeliverablesPdf(site, taskDeliverableFrequencyLabel);
        const filename = `task-deliverables-${String(site.name || 'site').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase()}.pdf`;
        if (action === 'download') {
          pdf.save(filename);
        } else {
          const url = pdf.output('bloburl');
          previewWindow.opener = null;
          previewWindow.location.href = url;
          window.setTimeout(() => URL.revokeObjectURL(url), 120000);
        }
      } catch (err) {
        previewWindow?.close();
        showToast(err.message || 'Could not create the deliverable PDF.', 'error');
      } finally {
        button.disabled = false;
      }
    });

    function printRatingReportPdf() {
      const data = _rrLast;
      if (!data?.rows) return showToast('Generate the report first', 'error');
      const qs = data.questions || [];
      const fmt = (v) => (v == null ? '-' : Number(v).toFixed(1));
      downloadReportPdf({
        title: 'Rating Report',
        subtitle: `${data.from} → ${data.to} · ${data.summary?.total || 0} tasks rated · avg ${fmt(data.summary?.avg_rating)}/5`,
        filename: `rating-report-${data.from}.pdf`,
        sections: [
          {
            heading: 'Employee-wise average',
            head: ['SR', 'Employee', 'Tasks', 'Avg', ...qs.map((q) => q.label), 'Low (1-2)'],
            body: (data.employees || []).map((e, i) => [
              String(i + 1), pdfCell(e.employee), String(e.tasks_rated), fmt(e.avg_rating),
              ...qs.map((q) => fmt(e.answers_avg?.[q.key])), String(e.low_ratings),
            ]),
          },
          {
            heading: 'Task-wise ratings',
            head: ['SR', 'Employee', 'Project', 'Task', 'Rating', 'Feedback', 'Verifier', 'Date'],
            body: (data.rows || []).map((r) => [
              String(r.sr), pdfCell(r.employee), pdfCell(r.project), pdfCell(r.description),
              `${r.rating}/5`, pdfCell(r.feedback), pdfCell(r.verifier), String(r.rated_at || '').slice(0, 10),
            ]),
          },
        ],
      });
    }

    document.getElementById('rrGenBtn')?.addEventListener('click', loadRatingReport);
    document.getElementById('rrPdfBtn')?.addEventListener('click', printRatingReportPdf);

    async function loadEmpReport() {
      const body = document.getElementById('erBody');
      if (!body) return;
      erDefaultDates();
      await fillEmpReportEmployees();
      const from = document.getElementById('erFrom')?.value || '';
      const to = document.getElementById('erTo')?.value || '';
      const emp = document.getElementById('erEmployee')?.value || '';
      if (!from || !to) {
        body.innerHTML = '<div class="empty-state">Select From and To dates</div>';
        return;
      }
      body.innerHTML = '<div class="empty-state">Loading Emp Report…</div>';
      try {
        const qs = new URLSearchParams({ from, to });
        if (emp) qs.set('employee_id', emp);
        const response = await api(`/delay-report/emp?${qs}`);
        const data = {
          ...response,
          rows: (response.rows || []).map((row) => ({
            ...row,
            deadline_label: empReportDeadlineLabel(row),
            hold_resume_label: empReportHoldResumeLabel(row.hold_resume_label),
          })),
        };
        _erLast = data;
        body.innerHTML = renderEmpReportTable(data);
      } catch (err) {
        body.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
      }
    }

    function printEmpReportPdf() {
      const data = _erLast;
      if (!data?.rows) return showToast('Generate the report first', 'error');
      const showEmp = !document.getElementById('erEmployee')?.value;
      const head = ['SR'];
      if (showEmp) head.push('Employee');
      head.push(
        'Project', 'Task description', 'Timestamp (Assigned)', 'Emp Acceptance Time',
        'Hrs to Complete', 'Hold / Resume', 'Total Hold', 'Due', 'Hours Taken', 'Submitted', 'Status', 'Early / Delay', 'Rating'
      );
      const body = data.rows.map((r) => {
        const row = [pdfCell(r.sr)];
        if (showEmp) row.push(pdfCell(r.employee));
        const changeCounts = r.change_counts_label || empReportChangeCountLabel(r);
        const project = changeCounts
          ? `${pdfCell(r.project)} (${pdfCell(changeCounts)})`
          : pdfCell(r.project);
        row.push(
          project, pdfCell(r.description), pdfCell(r.assigned_label), pdfCell(r.accepted_label),
          pdfCell(r.hours_label), pdfCell(r.hold_resume_label), pdfCell(r.total_hold_label),
          pdfCell(r.deadline_label), pdfCell(formatFmsHoursAndMinutes(r.employee_hours_taken ?? 0)),
          pdfCell(r.submitted_label), pdfCell(r.status),
          pdfCell(r.timing_label), r.rating != null ? ratingStarsText(r.rating) : '—'
        );
        return row;
      });
      const s = data.summary || {};
      downloadReportPdf({
        title: 'Emp Report',
        subtitle: `${String(data.from || '').slice(0, 10)} → ${String(data.to || '').slice(0, 10)} · ${s.total || 0} tasks · ${s.delayed || 0} delayed · ${s.on_time || 0} on time · ${s.na || 0} N/A`,
        filename: `emp-report-${String(data.from || '').slice(0, 10)}.pdf`,
        sections: [{ heading: 'Tasks', head, body }],
      });
      showToast('Print box opened. All columns are on the page.', 'success');
    }

    // ─── Emp Report 2 — compact FMS-style employee report ───────────────────
    let _er2LastData = null;
    let _er2FiltersFilled = false;

    function er2DefaultDates() {
      const now = new Date();
      const pad = (value) => String(value).padStart(2, '0');
      const from = document.getElementById('er2From');
      const to = document.getElementById('er2To');
      if (from && !from.value) from.value = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`;
      if (to && !to.value) to.value = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    }

    function fillEr2Filters(rows) {
      if (_er2FiltersFilled) return;
      const employeeSelect = document.getElementById('er2Employee');
      const projectSelect = document.getElementById('er2Project');
      const unique = (items) => [...new Map(items.filter((item) => item.id).map((item) => [String(item.id), item])).values()];
      if (employeeSelect) {
        const employees = sortByLabel(unique(rows.map((row) => ({ id: row.person_id, name: row.person }))));
        employeeSelect.innerHTML = '<option value="">All employees</option>' +
          employees.map((employee) => `<option value="${escapeHtml(String(employee.id))}">${escapeHtml(employee.name)}</option>`).join('');
      }
      if (projectSelect) {
        const projects = sortByLabel(unique(rows.map((row) => ({ id: row.project_id, name: row.project }))));
        projectSelect.innerHTML = '<option value="">All projects</option>' +
          projects.map((project) => `<option value="${escapeHtml(String(project.id))}">${escapeHtml(project.name)}</option>`).join('');
      }
      _er2FiltersFilled = true;
    }

    function er2StepCell(step, sectionClass = '', leadTime = null) {
      if (!step || step.status === 'NA') return `<td class="fms-na${sectionClass}">—</td>`;
      const delay = step.delayHrs;
      let delayText = '—';
      let delayClass = '';
      if (delay != null) {
        delayText = formatFmsDelay(delay);
        delayClass = delay > 0 ? 'fms-delay-late' : 'fms-delay-early';
      }
      const statusClass = String(step.status || '').toLowerCase().replace(/\s+/g, '-');
      return `<td class="${sectionClass.trim()}">
        <div><b>P</b> ${escapeHtml(step.planned ? fmtSheetDateTime(step.planned) : '—')}</div>
        <div><b>A</b> ${escapeHtml(step.actual ? fmtSheetDateTime(step.actual) : '—')}</div>
        <div class="er2-status er2-status-${statusClass}">${escapeHtml(step.status)}</div>
        <div class="${delayClass}">${escapeHtml(delayText)}</div>
        ${leadTime != null ? `<div><b>Lead:</b> ${escapeHtml(formatFmsLeadTime(leadTime))}</div>` : ''}
      </td>`;
    }

    function renderEmpReport2(data) {
      const rows = data.rows || [];
      const steps = data.steps || [];
      const summary = data.summary || {};
      const cards = [
        ['Total', rows.length, 'er2-summary-total'],
        ['On time', summary.on_time || 0, 'er2-summary-on-time'],
        ['Delayed', summary.delayed || 0, 'er2-summary-delayed'],
        ['Overdue', summary.overdue || 0, 'er2-summary-overdue'],
        ['Pending', summary.pending || 0, 'er2-summary-pending'],
      ].map(([label, value, css]) =>
        `<div class="er2-summary-card ${css}"><strong>${value}</strong><span>${label}</span></div>`
      ).join('');
      const body = rows.map((row) => `
        <tr>
          <td>${escapeHtml(row.project)}</td>
          <td class="er2-work-description">
            <div><b>${escapeHtml(row.work_type || '—')}</b></div>
            <div>${escapeHtml(row.description || '—')}</div>
          </td>
          <td>${escapeHtml(row.person)}</td>
          <td>${escapeHtml(formatFmsHoursAndMinutes(row.total_hours_assigned || 0))}</td>
          ${steps.map((step) => {
            const sectionClass = step.key === 'updation'
              ? ' er2-cell-updation'
              : step.key === 'correction_1'
                ? ' er2-cell-correction'
                : step.key === 'verification_1' || step.key === 'verification_2'
                  ? ' er2-cell-verification'
                  : '';
            const offset = ['verification_1', 'correction_1', 'verification_2'].includes(step.key)
              ? `<td class="er2-cell-spacer ${step.key === 'correction_1' ? 'er2-cell-spacer-correction' : 'er2-cell-spacer-verification'}"></td>`
              : '';
            const leadTimeClass = step.key === 'updation'
              ? ' er2-cell-updation'
              : step.key === 'correction_1'
                ? ' er2-cell-correction'
                : step.key === 'verification_1' || step.key === 'verification_2'
                  ? ' er2-cell-verification'
                  : '';
            const leadTime = step.key === 'updation'
              ? row.updation_lead_time_hrs
              : step.key === 'correction_1'
                ? row.correction_lead_time_hrs
                : step.key === 'verification_1'
                  ? row.verification_1_lead_time_hrs
                  : step.key === 'verification_2'
                    ? row.verification_2_lead_time_hrs
                    : null;
            return `${offset}${er2StepCell(row.steps?.[step.key], sectionClass, leadTime)}`;
          }).join('')}
          <td class="er2-history-cell">${escapeHtml(row.hold_resume_label || '—')}</td>
          <td class="er2-performance-cell">
            <div><b>Assigned:</b> ${escapeHtml(formatFmsHoursAndMinutes(row.total_hours_assigned || 0))}</div>
            <div><b>Taken:</b> ${escapeHtml(formatFmsHoursAndMinutes(row.employee_hours_taken || 0))}</div>
            <div><b>Overdue/Early:</b> <span class="${Number(row.overdue_hours) > 0 ? 'er2-value-overdue' : 'er2-value-early'}">${escapeHtml(formatFmsDelay(row.overdue_hours || 0))}</span></div>
            <div><b>Original Due:</b> ${escapeHtml(row.original_target_date ? fmtSheetDateTime(row.original_target_date) : '—')}</div>
            <div><b>Completed:</b> ${escapeHtml(row.completed_on ? fmtSheetDateTime(row.completed_on) : '—')}</div>
            <div><b>Rating:</b> <span class="er2-value-rating">${row.rating == null ? '—' : escapeHtml(`${Number(row.rating).toFixed(1)} / 5`)}</span></div>
          </td>
        </tr>
      `).join('') || '<tr><td colspan="99" class="empty-state">No tasks in this range</td></tr>';

      return `<div class="er2-report">
        <div class="er2-title">EMP REPORT 2 — FMS PERFORMANCE VIEW</div>
        <div class="er2-summary">${cards}</div>
        <div class="dr-table-wrap er2-table-wrap">
          <table class="dr-table er2-table">
            <thead><tr>
              <th>Project</th><th>Work Type / Task Description</th><th>Employee</th><th>Total Hours</th>
              ${steps.map((step, index) => {
                const sectionClass = step.key === 'updation'
                  ? 'er2-head-updation'
                  : step.key === 'correction_1'
                    ? 'er2-head-correction'
                    : step.key === 'verification_1' || step.key === 'verification_2'
                      ? 'er2-head-verification'
                      : 'er2-head-employee';
                const offset = ['verification_1', 'correction_1', 'verification_2'].includes(step.key)
                  ? `<th class="er2-head-spacer ${step.key === 'correction_1' ? 'er2-head-spacer-correction' : 'er2-head-spacer-verification'}"></th>`
                  : '';
                return `${offset}<th class="${sectionClass}">${escapeHtml(step.label)}</th>`;
              }).join('')}
              <th class="er2-head-performance">Hold / Resume</th><th class="er2-head-performance">Performance Summary</th>
            </tr></thead>
            <tbody>${body}</tbody>
          </table>
        </div>
      </div>`;
    }

    async function loadEmpReport2() {
      const body = document.getElementById('er2Body');
      const exportButton = document.getElementById('er2XlsBtn');
      if (!body) return;
      er2DefaultDates();
      const from = document.getElementById('er2From')?.value || '';
      const to = document.getElementById('er2To')?.value || '';
      const employee = document.getElementById('er2Employee')?.value || '';
      const project = document.getElementById('er2Project')?.value || '';
      if (!from || !to) {
        body.innerHTML = '<div class="empty-state">Select From and To dates</div>';
        return;
      }
      body.innerHTML = '<div class="empty-state">Loading Emp Report 2…</div>';
      if (exportButton) exportButton.disabled = true;
      try {
        const query = new URLSearchParams({ range: 'custom', from, to });
        if (employee) query.set('person', employee);
        if (project) query.set('project', project);
        const data = await api(`/tasks/fms?${query}`);
        const rows = data.rows || [];
        fillEr2Filters(rows);
        const summary = { total: rows.length, on_time: 0, delayed: 0, overdue: 0, pending: 0 };
        rows.forEach((row) => {
          const steps = Object.values(row.steps || {}).filter((step) => step.status !== 'NA');
          if (steps.some((step) => step.status === 'Overdue')) summary.overdue += 1;
          else if (steps.some((step) => step.status === 'Delayed')) summary.delayed += 1;
          else if (steps.some((step) => step.status === 'Pending')) summary.pending += 1;
          else if (steps.length && steps.every((step) => step.status === 'Done')) summary.on_time += 1;
        });
        _er2LastData = { ...data, summary };
        body.innerHTML = renderEmpReport2(_er2LastData);
        if (exportButton) exportButton.disabled = !rows.length;
      } catch (err) {
        _er2LastData = null;
        body.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
      }
    }

    async function downloadEmpReport2Excel() {
      if (!_er2LastData?.rows?.length) return showToast('Generate Emp Report 2 first', 'error');
      const ExcelJS = (await import('exceljs')).default;
      const { saveAs } = await import('file-saver');
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Emp Report 2');
      const steps = _er2LastData.steps || [];
      const headers = [
        'Project', 'Work Type / Task Description', 'Employee', 'Total Hours',
        ...steps.map((step) => step.label),
        'Hold / Resume', 'Performance Summary',
      ];
      sheet.addRow(['EMP REPORT 2 - FMS PERFORMANCE VIEW']);
      sheet.mergeCells(1, 1, 1, headers.length);
      sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 14 };
      sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F4C5C' } };
      sheet.getRow(1).alignment = { horizontal: 'center' };
      const summaryRow = sheet.addRow([
        `Total: ${_er2LastData.summary?.total || 0}   |   On time: ${_er2LastData.summary?.on_time || 0}   |   Delayed: ${_er2LastData.summary?.delayed || 0}   |   Overdue: ${_er2LastData.summary?.overdue || 0}   |   Pending: ${_er2LastData.summary?.pending || 0}`,
      ]);
      sheet.mergeCells(2, 1, 2, headers.length);
      summaryRow.font = { bold: true, color: { argb: 'FF334155' } };
      summaryRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      summaryRow.alignment = { horizontal: 'center' };
      const groupRow = sheet.addRow(headers);
      groupRow.height = 28;
      const summaryColumnStart = 5 + steps.length + 1;
      for (let column = 1; column <= 4; column += 1) {
        groupRow.getCell(column).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E78' } };
        groupRow.getCell(column).font = { bold: true, color: { argb: 'FFFFFFFF' } };
        groupRow.getCell(column).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      }
      steps.forEach((step, index) => {
        const column = 5 + index;
        const fill = step.key === 'updation'
          ? 'FFDBEAFE'
          : step.key === 'correction_1'
            ? 'FFF3E8FF'
            : step.key === 'verification_1' || step.key === 'verification_2'
              ? 'FFDCEBE1'
              : 'FFFDE9D9';
        const color = step.key === 'updation'
          ? 'FF1D4ED8'
          : step.key === 'correction_1'
            ? 'FF7E22CE'
            : step.key === 'verification_1' || step.key === 'verification_2'
              ? 'FF14532D'
              : 'FF7C2D12';
        groupRow.getCell(column).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
        groupRow.getCell(column).font = { bold: true, color: { argb: color } };
        groupRow.getCell(column).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      });
      for (let index = 0; index < 2; index += 1) {
        const column = summaryColumnStart + index;
        groupRow.getCell(column).value = headers[column - 1];
        groupRow.getCell(column).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDE9D9' } };
        groupRow.getCell(column).font = { bold: true, color: { argb: 'FF7C2D12' } };
        groupRow.getCell(column).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      }

      _er2LastData.rows.forEach((row) => {
        const values = [
          row.project,
          `${row.work_type || '—'}\n${row.description || '—'}`,
          row.person,
          formatFmsHoursAndMinutes(row.total_hours_assigned || 0),
        ];
        steps.forEach((step) => {
          const value = row.steps?.[step.key];
          const lines = [
            value?.planned ? `P ${fmtSheetDateTime(value.planned)}` : 'P —',
            value?.actual ? `A ${fmtSheetDateTime(value.actual)}` : 'A —',
            value?.status || '—',
            value?.delayHrs == null ? '—' : formatFmsDelay(value.delayHrs),
          ];
          const leadTime = step.key === 'updation'
            ? row.updation_lead_time_hrs
            : step.key === 'correction_1'
              ? row.correction_lead_time_hrs
              : step.key === 'verification_1'
                ? row.verification_1_lead_time_hrs
                : step.key === 'verification_2'
                  ? row.verification_2_lead_time_hrs
                  : null;
          if (leadTime != null) lines.push(`Lead: ${formatFmsLeadTime(leadTime)}`);
          values.push(lines.join('\n'));
        });
        values.push(row.hold_resume_label || '—');
        values.push([
          `Assigned: ${formatFmsHoursAndMinutes(row.total_hours_assigned || 0)}`,
          `Taken: ${formatFmsHoursAndMinutes(row.employee_hours_taken || 0)}`,
          `Overdue/Early: ${formatFmsDelay(row.overdue_hours || 0)}`,
          `Original Due: ${row.original_target_date ? fmtSheetDateTime(row.original_target_date) : '—'}`,
          `Completed: ${row.completed_on ? fmtSheetDateTime(row.completed_on) : '—'}`,
          `Rating: ${row.rating == null ? '—' : `${Number(row.rating).toFixed(1)} / 5`}`,
        ].join('\n'));
        const excelRow = sheet.addRow(values);
        excelRow.alignment = { vertical: 'top', wrapText: true };
        const performanceCell = excelRow.getCell(summaryColumnStart);
        const performanceLines = [
          `Assigned: ${formatFmsHoursAndMinutes(row.total_hours_assigned || 0)}`,
          `Taken: ${formatFmsHoursAndMinutes(row.employee_hours_taken || 0)}`,
          `Overdue/Early: ${formatFmsDelay(row.overdue_hours || 0)}`,
          `Original Due: ${row.original_target_date ? fmtSheetDateTime(row.original_target_date) : '—'}`,
          `Completed: ${row.completed_on ? fmtSheetDateTime(row.completed_on) : '—'}`,
          `Rating: ${row.rating == null ? '—' : `${Number(row.rating).toFixed(1)} / 5`}`,
        ];
        performanceCell.value = {
          richText: performanceLines.flatMap((line, index) => {
            const ratingLine = line.startsWith('Rating:');
            return [
              {
                text: line,
                font: {
                  color: { argb: ratingLine ? 'FFD97706' : 'FF000000' },
                  bold: ratingLine,
                },
              },
              ...(index < performanceLines.length - 1
                ? [{ text: '\n', font: { color: { argb: 'FF000000' } } }]
                : []),
            ];
          }),
        };
        steps.forEach((step, index) => {
          const cell = excelRow.getCell(5 + index);
          const statusColors = {
            Done: 'FF15803D',
            Delayed: 'FFB45309',
            Overdue: 'FFB91C1C',
            Pending: 'FF475569',
          };
          const delay = row.steps?.[step.key]?.delayHrs;
          const color = delay != null
            ? (delay > 0 ? 'FFB91C1C' : 'FF15803D')
            : statusColors[row.steps?.[step.key]?.status] || 'FF334155';
          cell.font = { bold: true, color: { argb: color } };
        });
      });

      sheet.columns.forEach((column, index) => {
        column.width = index < 4 ? 24 : index === 1 ? 38 : index >= 4 && index < summaryColumnStart - 1 ? 28 : index === summaryColumnStart - 2 ? 34 : index === summaryColumnStart - 1 ? 42 : 18;
      });
      sheet.freezePane = 'A4';
      sheet.autoFilter = { from: 'A3', to: { row: 3 + _er2LastData.rows.length, column: headers.length } };
      const buffer = await workbook.xlsx.writeBuffer();
      saveAs(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `emp-report-2-${_er2LastData.from?.slice(0, 10) || 'report'}.xlsx`);
    }

    document.getElementById('er2GenBtn')?.addEventListener('click', loadEmpReport2);
    document.getElementById('er2XlsBtn')?.addEventListener('click', downloadEmpReport2Excel);

    async function loadMdoDelayReport() {
      const body = document.getElementById('mdoDrBody');
      if (!body) return;
      const range = document.getElementById('mdoDrRange')?.value || 'month';
      body.innerHTML = '<div class="empty-state">Loading MDO Task Delay Report…</div>';
      try {
        const data = await api(`/mdo/task-report?range=${encodeURIComponent(range)}`);
        const rows = data.rows || [];
        const s = data.summary || {};
        const tableRows = rows.map((r, i) => `
          <tr class="${i % 2 === 0 ? 'dr-alt' : ''} ${r.delay ? 'dr-delayed-row' : ''}" data-idx="${i}">
            <td class="dr-c">${r.sr ?? '—'}</td>
            <td>${escapeHtml(r.employee)}</td>
            <td><div class="dr-desc-clamp">${escapeHtml(r.description)}</div></td>
            <td>${escapeHtml(r.task_type)}</td>
            <td style="white-space:nowrap">${escapeHtml(r.accepted_label)}</td>
            <td style="white-space:nowrap">${escapeHtml(r.done_label)}</td>
            <td style="white-space:nowrap">${escapeHtml(r.due_label)}</td>
            <td class="${r.delay ? 'dr-delayed' : 'dr-ontime'}">${escapeHtml(r.delay ? `Yes — ${r.delay_label}` : r.delay_label)}</td>
            <td>${escapeHtml(r.status)}</td>
          </tr>`).join('')
          || `<tr><td colspan="9" class="empty-state">No MDO Office Work tasks in this range</td></tr>`;
        body.innerHTML = `<div class="dr-report" id="mdoDrReport">
          <h1 class="dr-title">MDO Task Delay Report</h1>
          <p class="dr-sub">${escapeHtml(String(data.from || '').slice(0, 10))} → ${escapeHtml(String(data.to || '').slice(0, 10))}
            · ${s.total || 0} tasks · <span class="dr-delayed">${s.delayed || 0} delayed</span>
            · <span class="dr-ontime">${s.on_time || 0} on time</span>
            · ${s.pending || 0} not done</p>
          <div class="dr-table-wrap"><table class="dr-table">
            <thead><tr>
              <th>SR</th><th>Employee</th><th>Task description</th><th>Task type</th>
              <th>Accepted</th><th>Marked done</th><th>Due</th><th>Delay?</th><th>Status</th>
            </tr></thead>
            <tbody>${tableRows}</tbody>
          </table></div>
        </div>`;

        // Wire row click
        document.getElementById('mdoDrReport')?.querySelector('tbody')?.addEventListener('click', (e) => {
          const tr = e.target.closest('tr[data-idx]');
          if (!tr) return;
          const r = rows[+tr.dataset.idx];
          if (!r) return;
          showDrPopup(r.description, [
            { label: 'Employee', value: r.employee },
            { label: 'Task Type', value: r.task_type },
            { label: 'Accepted', value: r.accepted_label },
            { label: 'Marked Done', value: r.done_label },
            { label: 'Due', value: r.due_label },
            { label: 'Delay?', value: r.delay ? `Yes — ${r.delay_label}` : r.delay_label, cls: r.delay ? 'dr-delayed' : 'dr-ontime' },
            { label: 'Status', value: r.status },
          ]);
        });
      } catch (err) {
        body.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
      }
    }

    document.getElementById('mdoDrGenBtn')?.addEventListener('click', () => loadMdoDelayReport());
    document.getElementById('mdoDrRange')?.addEventListener('change', () => loadMdoDelayReport());

    function printDelayReportPdf() {
      const data = _drLast;
      if (!data?.rows) return showToast('Generate the report first', 'error');
      const showEmp = !document.getElementById('drEmployee')?.value;
      const head = ['SR'];
      if (showEmp) head.push('Employee');
      head.push(
        'Project', 'Task description', 'Timestamp (Assigned)', 'Emp Acceptance Time',
        'Hrs to Complete', 'Hold / Resume', 'Total Hold', 'Due', 'Sent for verification',
        'Work status', 'Work delay', 'Start Verification', 'Verified', 'Verify status', 'Verify delay'
      );
      const body = data.rows.map((r) => {
        const row = [pdfCell(r.sr)];
        if (showEmp) row.push(pdfCell(r.employee));
        const project = r.reschedule_count > 0
          ? `${pdfCell(r.project)} (rescheduled ${r.reschedule_count}x)`
          : pdfCell(r.project);
        row.push(
          project, pdfCell(r.description), pdfCell(r.assigned_label), pdfCell(r.accepted_label),
          pdfCell(r.hours_label), pdfCell(r.hold_resume_label), pdfCell(r.total_hold_label),
          pdfCell(r.deadline_label), pdfCell(r.submitted_label), pdfCell(r.status), pdfCell(r.delay_label),
          pdfCell(r.verify_started_label), pdfCell(r.verified_label), pdfCell(r.verify_status), pdfCell(r.verify_delay_label)
        );
        return row;
      });
      const s = data.summary || {};
      downloadReportPdf({
        title: 'Emp Delay Report',
        subtitle: `${String(data.from || '').slice(0, 10)} → ${String(data.to || '').slice(0, 10)} · ${s.total || 0} tasks · ${s.delayed || 0} delayed · ${s.on_time || 0} on time · ${s.na || 0} N/A`,
        filename: `emp-delay-report-${String(data.from || '').slice(0, 10)}.pdf`,
        sections: [{ heading: 'Tasks', head, body }],
        allowRowBreaks: true,
      });
      showToast('Print box opened. All columns are on the page.', 'success');
    }

    document.getElementById('drGenBtn')?.addEventListener('click', () => loadDelayReport());
    document.getElementById('drRange')?.addEventListener('change', () => loadDelayReport());
    document.getElementById('drEmployee')?.addEventListener('change', () => loadDelayReport());
    document.getElementById('drPdfBtn')?.addEventListener('click', () => printDelayReportPdf());
    document.getElementById('erGenBtn')?.addEventListener('click', () => loadEmpReport());
    document.getElementById('erEmployee')?.addEventListener('change', () => loadEmpReport());
    document.getElementById('erFrom')?.addEventListener('change', () => loadEmpReport());
    document.getElementById('erTo')?.addEventListener('change', () => loadEmpReport());
    document.getElementById('erPdfBtn')?.addEventListener('click', () => printEmpReportPdf());
    document.getElementById('drWaBtn')?.addEventListener('click', async () => {
      if (!confirm('Send last-week Task Delay Report on WhatsApp to each employee + their head now?')) return;
      try {
        showToast('Sending WhatsApp reports…', 'success');
        const result = await api('/delay-report/send-monday-now', { method: 'POST' });
        showToast(
          `WA done · emp ${result.employees_messaged || 0} · heads ${result.heads_messaged || 0}`,
          'success'
        );
      } catch (err) {
        showToast(err.message || 'WhatsApp send failed', 'error');
      }
    });

    // ─── Task History (employee's own completed / verified tasks) ───────────────
    let _thAllRows = [];   // full unfiltered dataset for client-side filtering

    function _thPopulateDropdowns(rows) {
      const projSel = document.getElementById('th-filter-project');
      const typeSel = document.getElementById('th-filter-type');
      const empWrap = document.getElementById('th-filter-emp-wrap');
      const empSel = document.getElementById('th-filter-employee');

      const isAdmin = state?.user?.role === 'admin';
      if (empWrap && empSel) {
        if (isAdmin) {
          empWrap.hidden = false;
          const prevE = empSel.value;
          const empList = state.master?.employees || [];
          fillSelect(empSel, empList, {
            placeholder: 'All employees',
            labelKey: 'full_name',
          });
          if (prevE && empList.some((e) => e.id === prevE)) empSel.value = prevE;
        } else {
          empWrap.hidden = true;
        }
      }

      if (!projSel || !typeSel) return;

      // Only populate once per data load (preserve user's current selection)
      const uniq = (arr, key) => [...new Map(arr.filter((x) => x[key]?.id).map((x) => [x[key].id, x[key]])).values()];
      const sortedProj = sortByLabel(uniq(rows, 'project'));
      const sortedType = sortByLabel(uniq(rows, 'task_type'));

      const prevP = projSel.value;
      projSel.innerHTML = '<option value="">All projects</option>' +
        sortedProj.map((p) => `<option value="${escapeHtml(String(p.id))}">${escapeHtml(p.name)}</option>`).join('');
      if ([...projSel.options].some((o) => o.value === prevP)) projSel.value = prevP;

      const prevT = typeSel.value;
      typeSel.innerHTML = '<option value="">All types</option>' +
        sortedType.map((t) => `<option value="${escapeHtml(String(t.id))}">${escapeHtml(t.name)}</option>`).join('');
      if ([...typeSel.options].some((o) => o.value === prevT)) typeSel.value = prevT;
    }

    function _thApplyFilters() {
      const q = (document.getElementById('th-filter-q')?.value || '').toLowerCase().trim();
      const emp = document.getElementById('th-filter-employee')?.value || '';
      const project = document.getElementById('th-filter-project')?.value || '';
      const type = document.getElementById('th-filter-type')?.value || '';
      const status = document.getElementById('th-filter-status')?.value || '';
      const from = document.getElementById('th-filter-from')?.value || '';
      const to = document.getElementById('th-filter-to')?.value || '';

      let rows = _thAllRows;
      if (q) rows = rows.filter((r) =>
        (r.description || '').toLowerCase().includes(q) ||
        (r.project?.name || '').toLowerCase().includes(q) ||
        (r.task_type?.name || '').toLowerCase().includes(q) ||
        (r.assigned_to_user?.full_name || '').toLowerCase().includes(q));
      if (emp) rows = rows.filter((r) => String(r.assigned_to || r.assigned_to_user?.id || '') === emp);
      if (project) rows = rows.filter((r) => String(r.project?.id || '') === project);
      if (type) rows = rows.filter((r) => String(r.task_type?.id || '') === type);
      if (status) rows = rows.filter((r) => r.status === status);
      if (from) rows = rows.filter((r) => r.target_date >= from);
      if (to) rows = rows.filter((r) => r.target_date <= to);

      _thRender(rows);

      const countEl = document.getElementById('thFilterCount');
      if (countEl) {
        const isFiltered = q || emp || project || type || status || from || to;
        countEl.hidden = !isFiltered;
        countEl.textContent = isFiltered ? `Showing ${rows.length} of ${_thAllRows.length} tasks` : '';
      }
    }

    // "View" button for a task's checklist (opens the checklist popup with Download PDF).
    function makeChecklistButton(task) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ghost-btn-text';
      btn.textContent = '👁 View';
      btn.addEventListener('click', () => openChecklistView({ taskId: task.id, taskLabel: task.description || '' }));
      return btn;
    }

    function _thRender(rows) {
      const tbody = document.getElementById('thTableBody');
      const cardList = document.getElementById('thCardList');
      if (!tbody) return;

      if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="9" class="empty-state"><span class="emoji">📭</span>No completed tasks found</td></tr>`;
        if (cardList) cardList.innerHTML = `<div class="empty-state"><span class="emoji">📭</span>No completed tasks found</div>`;
        return;
      }

      const isAdmin = state?.user?.role === 'admin';

      // ── Desktop table ────────────────────────────────────────────────────────
      tbody.innerHTML = '';
      rows.forEach((task, i) => {
        const tr = document.createElement('tr');

        // Sr No
        const tdSr = document.createElement('td');
        tdSr.innerHTML = `<span class="sr-number">${i + 1}</span>`;

        // Task details
        const tdDetails = document.createElement('td');
        tdDetails.className = 'task-name-cell';
        tdDetails.innerHTML = buildTaskDetailsHtml(task, { showAssignee: isAdmin });

        // Accepted date (after Task details)
        const tdAccepted = document.createElement('td');
        tdAccepted.className = 'th-date-cell';
        tdAccepted.textContent = fmtDateOnly(task.accepted_at || task.first_accepted_at);

        // Target date
        const tdTarget = document.createElement('td');
        tdTarget.className = 'th-date-cell';
        tdTarget.textContent = fmtDateOnly(task.target_date);

        // Completed on — use verified_at > sent_for_verification_at > updated_at as proxy
        const completedAt = task.verified_at || task.sent_for_verification_at || task.updated_at;
        const tdDone = document.createElement('td');
        tdDone.className = 'th-date-cell';
        tdDone.textContent = fmtDateOnly(completedAt);

        // Priority
        const tdPriority = document.createElement('td');
        tdPriority.className = 'th-center';
        tdPriority.innerHTML = `<span class="pill pill-${escapeHtml(task.priority || 'Low')}">${escapeHtml(task.priority || '—')}</span>`;

        // Status
        const tdStatus = document.createElement('td');
        const statusCls = task.status === 'Verified' ? 'pill-Completed' : 'pill-InProgress';
        const statusIcon = task.status === 'Verified' ? '✅' : '✔️';
        tdStatus.innerHTML = `<span class="pill ${statusCls}">${statusIcon} ${escapeHtml(task.status)}</span>`;

        // Verified by
        const tdVerifier = document.createElement('td');
        const verifierName = task.verifier?.full_name || task.verifier_user?.full_name || '';
        tdVerifier.innerHTML = verifierName
          ? `<span class="th-verifier">${escapeHtml(verifierName)}</span>`
          : `<span class="media-none">—</span>`;

        // Checklist — View opens the task's checklist popup
        const tdChecklist = document.createElement('td');
        tdChecklist.className = 'th-center';
        tdChecklist.appendChild(makeChecklistButton(task));

        tr.append(tdSr, tdDetails, tdAccepted, tdTarget, tdDone, tdPriority, tdStatus, tdVerifier, tdChecklist);

        tbody.appendChild(tr);
      });

      // ── Mobile cards ─────────────────────────────────────────────────────────
      if (!cardList) return;
      cardList.innerHTML = '';
      rows.forEach((task) => {
        const completedAt = task.verified_at || task.sent_for_verification_at || task.updated_at;
        const statusCls = task.status === 'Verified' ? 'pill-Completed' : 'pill-InProgress';
        const statusIcon = task.status === 'Verified' ? '✅' : '✔️';
        const verifierName = task.verifier?.full_name || task.verifier_user?.full_name || '';

        const card = document.createElement('div');
        card.className = 'task-card th-card';
        card.innerHTML = `
          <div class="task-card-header">
            <span class="pill ${statusCls}" style="font-size:0.7rem">${statusIcon} ${escapeHtml(task.status)}</span>
            <span class="pill pill-${escapeHtml(task.priority || 'Low')}" style="font-size:0.7rem">${escapeHtml(task.priority || '—')}</span>
          </div>
          <div class="task-card-body">
            ${isAdmin && task.assigned_to_user?.full_name ? `<div class="task-detail-line"><span class="task-detail-label">Assignee:</span> ${escapeHtml(task.assigned_to_user.full_name)}</div>` : ''}
            <div class="task-detail-line"><span class="task-detail-label">Project:</span> ${escapeHtml(task.project?.name ?? '—')}</div>
            <div class="task-detail-line"><span class="task-detail-label">Type:</span> ${escapeHtml(task.task_type?.name ?? '—')}</div>
            <div class="task-detail-line th-card-desc">${escapeHtml(task.description || '—')}</div>
            <div class="task-card-meta">
              <span>🤝 Accepted: ${escapeHtml(fmtDateOnly(task.accepted_at || task.first_accepted_at))}</span>
              <span>🗓 Target: ${escapeHtml(fmtDateOnly(task.target_date))}</span>
              <span>✔ Done: ${escapeHtml(fmtDateOnly(completedAt))}</span>
              ${verifierName ? `<span>👤 ${escapeHtml(verifierName)}</span>` : ''}
            </div>
          </div>`;
        card.querySelector('.task-card-body')?.appendChild(makeChecklistButton(task));
        cardList.appendChild(card);
      });
    }

    async function loadTaskHistory() {
      const tbody = document.getElementById('thTableBody');
      const cardList = document.getElementById('thCardList');
      if (!tbody) return;

      tbody.innerHTML = `<tr><td colspan="9" class="empty-state">Loading task history…</td></tr>`;
      if (cardList) cardList.innerHTML = `<div class="empty-state">Loading task history…</div>`;

      try {
        // Existing tasks table in Supabase via /tasks/my-history
        // (No separate task-history table needed or created)
        const role = String(state?.user?.role || '').toLowerCase();
        const isAdmin = role === 'admin';
        const empSel = document.getElementById('th-filter-employee');
        const selectedEmp = empSel?.value || '';

        let url = '/tasks/my-history';
        const params = new URLSearchParams();
        if (isAdmin) {
          params.set('all', 'true');
          if (selectedEmp) params.set('employee_id', selectedEmp);
        }
        const qs = params.toString();
        if (qs) url += '?' + qs;

        let all = await api(url).catch((err) => {
          console.warn('my-history fetch error, trying fallback:', err);
          return null;
        });

        if (!all) {
          all = await api('/tasks/my?status=Completed').catch(() => []);
        }

        const isDone = (t) => {
          const s = String(t.status || '').toLowerCase().trim();
          const vs = String(t.verification_status || '').toLowerCase().trim();
          return s.includes('completed') || s.includes('verified') || vs.includes('verified');
        };

        const doneAt = (t) =>
          t.verified_at || t.first_verified_at || t.completed_at ||
          t.sent_for_verification_at || t.updated_at || '';

        _thAllRows = (Array.isArray(all) ? all : [])
          .filter((t) => String(t.status || '').toLowerCase().trim() !== 'rejected' && isDone(t))
          .map((t) => {
            const vs = String(t.verification_status || '').toLowerCase().trim();
            const s = String(t.status || '').toLowerCase().trim();
            const isVerified = vs.includes('verified') || s === 'verified';
            return {
              ...t,
              status: isVerified ? 'Verified' : 'Completed',
            };
          })
          .sort((a, b) => String(doneAt(b)).localeCompare(String(doneAt(a))));

        _thPopulateDropdowns(_thAllRows);
        _thApplyFilters();
      } catch (err) {
        tbody.innerHTML = `<tr><td colspan="9" class="empty-state">${escapeHtml(err.message)}</td></tr>`;
        if (cardList) cardList.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
      }
    }

    // wire filter controls once DOM is ready
    __tfReadyFns.push(() => {
      const applyBtn = document.getElementById('th-filter-apply');
      const clearBtn = document.getElementById('th-filter-clear');
      const qInput = document.getElementById('th-filter-q');

      applyBtn?.addEventListener('click', () => _thApplyFilters());
      clearBtn?.addEventListener('click', () => {
        ['th-filter-q', 'th-filter-employee', 'th-filter-project', 'th-filter-type', 'th-filter-status', 'th-filter-from', 'th-filter-to']
          .forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.value = '';
          });
        _thApplyFilters();
      });

      // Live search on Enter / after debounce
      let _thDebounce;
      qInput?.addEventListener('input', () => {
        clearTimeout(_thDebounce);
        _thDebounce = setTimeout(() => _thApplyFilters(), 320);
      });

      // Dropdowns + date pickers apply immediately
      ['th-filter-employee', 'th-filter-project', 'th-filter-type', 'th-filter-status', 'th-filter-from', 'th-filter-to']
        .forEach((id) => document.getElementById(id)?.addEventListener('change', () => _thApplyFilters()));
    });

    // ─── Mobile filter popups (My Tasks, Task History, Recurring, All Delegated) ──
    __tfReadyFns.push(() => {
      const isMobile = () => window.matchMedia('(max-width: 768px)').matches;

      /**
       * Wire a mobile filter popup for pages that have a search bar.
       * - toggleId: id of the filter icon button
       * - popupId: id of the .filter-popup element
       * - closeId: id of the close (✕) button inside the popup
       * - mobileFields: map of field id suffix → desktop field id
       *   e.g. { 'project-m': 'my-tasks-filter-project', ... }
       * - applyId: mobile Apply button id
       * - clearId: mobile Clear button id
       * - applyFn: the actual filter function to call
       * - clearFields: array of desktop field ids to reset on clear
       */
      function wireFilterPopup({ toggleId, popupId, closeId, mobileToDesktop, applyId, clearId, applyFn, clearFields }) {
        const toggle = document.getElementById(toggleId);
        const popup = document.getElementById(popupId);
        const closeBtn = document.getElementById(closeId);
        const applyBtn = document.getElementById(applyId);
        const clearBtn = document.getElementById(clearId);
        if (!toggle || !popup) return;

        const openPopup = () => {
          // Sync desktop → mobile before opening (options + selected value)
          Object.entries(mobileToDesktop).forEach(([mId, dId]) => {
            const mEl = document.getElementById(mId);
            const dEl = document.getElementById(dId);
            if (!mEl || !dEl) return;
            // For selects, copy options then restore selected value
            if (mEl.tagName === 'SELECT' && dEl.tagName === 'SELECT') {
              mEl.innerHTML = dEl.innerHTML;
            }
            mEl.value = dEl.value;
          });
          popup.dataset.open = 'true';
          document.body.style.overflow = 'hidden';
        };
        const closePopup = () => {
          popup.dataset.open = 'false';
          document.body.style.overflow = '';
        };

        toggle.addEventListener('click', () => {
          if (!isMobile()) return;
          openPopup();
        });
        closeBtn?.addEventListener('click', closePopup);
        // Close on backdrop click
        popup.addEventListener('click', (e) => {
          if (e.target === popup) closePopup();
        });

        applyBtn?.addEventListener('click', () => {
          // Sync mobile → desktop
          Object.entries(mobileToDesktop).forEach(([mId, dId]) => {
            const mEl = document.getElementById(mId);
            const dEl = document.getElementById(dId);
            if (mEl && dEl) dEl.value = mEl.value;
          });
          closePopup();
          applyFn();
          // Show active-filter dot if any non-search field has a value
          const hasActive = Object.values(mobileToDesktop).some((dId) => {
            const el = document.getElementById(dId);
            return el && el.value !== '' && el.value !== 'open';
          });
          toggle.classList.toggle('has-filters', hasActive);
        });

        clearBtn?.addEventListener('click', () => {
          // Clear both mobile and desktop fields
          Object.entries(mobileToDesktop).forEach(([mId, dId]) => {
            const mEl = document.getElementById(mId);
            const dEl = document.getElementById(dId);
            if (mEl) mEl.value = '';
            if (dEl) dEl.value = '';
          });
          if (clearFields) {
            clearFields.forEach((id) => {
              const el = document.getElementById(id);
              if (el) el.value = '';
            });
          }
          closePopup();
          applyFn();
          toggle.classList.remove('has-filters');
        });
      }

      // ── My Tasks ──────────────────────────────────────────────────────────────
      wireFilterPopup({
        toggleId: 'myTasksFilterToggle',
        popupId: 'myTasksFilterPopup',
        closeId: 'myTasksFilterPopupClose',
        mobileToDesktop: {
          'my-tasks-filter-project-m': 'my-tasks-filter-project',
          'my-tasks-filter-type-m': 'my-tasks-filter-type',
          'my-tasks-filter-status-m': 'my-tasks-filter-status',
          'my-tasks-filter-from-m': 'my-tasks-filter-from',
          'my-tasks-filter-to-m': 'my-tasks-filter-to',
        },
        applyId: 'my-tasks-filter-apply-m',
        clearId: 'my-tasks-filter-clear-m',
        applyFn: () => document.getElementById('my-tasks-filter-apply')?.click(),
        clearFields: [],
      });

      // ── My Recurring Tasks ────────────────────────────────────────────────────
      wireFilterPopup({
        toggleId: 'myRecurringFilterToggle',
        popupId: 'myRecurringFilterPopup',
        closeId: 'myRecurringFilterPopupClose',
        mobileToDesktop: {
          'my-recurring-filter-project-m': 'my-recurring-filter-project',
          'my-recurring-filter-type-m': 'my-recurring-filter-type',
          'my-recurring-filter-status-m': 'my-recurring-filter-status',
          'my-recurring-filter-from-m': 'my-recurring-filter-from',
          'my-recurring-filter-to-m': 'my-recurring-filter-to',
        },
        applyId: 'my-recurring-filter-apply-m',
        clearId: 'my-recurring-filter-clear-m',
        applyFn: () => document.getElementById('my-recurring-filter-apply')?.click(),
        clearFields: [],
      });

      // ── Task History ──────────────────────────────────────────────────────────
      wireFilterPopup({
        toggleId: 'thFilterToggle',
        popupId: 'thFilterPopup',
        closeId: 'thFilterPopupClose',
        mobileToDesktop: {
          'th-filter-employee-m': 'th-filter-employee',
          'th-filter-project-m': 'th-filter-project',
          'th-filter-type-m': 'th-filter-type',
          'th-filter-from-m': 'th-filter-from',
          'th-filter-to-m': 'th-filter-to',
        },
        applyId: 'th-filter-apply-m',
        clearId: 'th-filter-clear-m',
        applyFn: () => document.getElementById('th-filter-apply')?.click(),
        clearFields: [],
      });

      // Also keep the Task History employee popup wrapper in sync with admin visibility
      const thEmpWrapM = document.getElementById('th-filter-emp-wrap-m');
      const thEmpWrap = document.getElementById('th-filter-emp-wrap');
      if (thEmpWrap && thEmpWrapM) {
        const obs = new MutationObserver(() => {
          thEmpWrapM.hidden = thEmpWrap.hidden;
        });
        obs.observe(thEmpWrap, { attributes: true, attributeFilter: ['hidden'] });
        thEmpWrapM.hidden = thEmpWrap.hidden;
      }

      // ── Recurring Tasks (view-recurring) ─────────────────────────────────────
      wireFilterPopup({
        toggleId: 'recurringFilterToggle',
        popupId: 'recurringFilterPopup',
        closeId: 'recurringFilterPopupClose',
        mobileToDesktop: {
          'recurring-filter-project-m': 'recurring-filter-project',
          'recurring-filter-type-m':    'recurring-filter-type',
          'recurring-filter-status-m':  'recurring-filter-status',
          'recurring-filter-from-m':    'recurring-filter-from',
          'recurring-filter-to-m':      'recurring-filter-to',
        },
        applyId: 'recurring-filter-apply-m',
        clearId: 'clearRecurringFilters-m',
        applyFn: () => document.getElementById('recurring-filter-apply')?.click(),
        clearFields: [],
      });

      // ── All Delegated Tasks ───────────────────────────────────────────────────
      const allToggle = document.getElementById('allTasksFilterToggle');
      const allPopup = document.getElementById('allTasksFilterPopup');
      const allClose = document.getElementById('allTasksFilterPopupClose');
      const allApplyM = document.getElementById('allTasksFilterApply-m');
      const allClearM = document.getElementById('clearAllFilters-m');

      const allMobileToDesktop = {
        'filter-department-m': 'filter-department',
        'filter-site-m': 'filter-site',
        'filter-employee-m': 'filter-employee',
        'filter-status-m': 'filter-status',
        'filter-created-from-m': 'filter-created-from',
        'filter-created-to-m': 'filter-created-to',
      };

      // Sync employee dropdown options when department changes in mobile popup
      const deptMEl = document.getElementById('filter-department-m');
      if (deptMEl) {
        deptMEl.addEventListener('change', () => {
          // Mirror desktop dept change to get employee list to update
          if (els.filterDepartment) {
            els.filterDepartment.value = deptMEl.value;
            els.filterDepartment.dispatchEvent(new Event('change', { bubbles: true }));
            // After desktop sync employee dropdown, copy its options back to mobile
            setTimeout(() => {
              const empM = document.getElementById('filter-employee-m');
              if (empM && els.filterEmployee) {
                empM.innerHTML = els.filterEmployee.innerHTML;
                empM.value = '';
              }
            }, 50);
          }
        });
      }

      if (allToggle && allPopup) {
        const openAllPopup = () => {
          // Sync desktop → mobile
          Object.entries(allMobileToDesktop).forEach(([mId, dId]) => {
            const mEl = document.getElementById(mId);
            const dEl = document.getElementById(dId);
            if (mEl && dEl) mEl.value = dEl.value;
          });
          // Also copy employee options from desktop dropdown
          const empM = document.getElementById('filter-employee-m');
          if (empM && els.filterEmployee) {
            empM.innerHTML = els.filterEmployee.innerHTML;
          }
          // Copy department options
          const deptM = document.getElementById('filter-department-m');
          if (deptM && els.filterDepartment) {
            deptM.innerHTML = els.filterDepartment.innerHTML;
          }
          // Copy site options
          const siteM = document.getElementById('filter-site-m');
          if (siteM && els.filterSite) {
            siteM.innerHTML = els.filterSite.innerHTML;
          }
          allPopup.dataset.open = 'true';
          document.body.style.overflow = 'hidden';
        };
        const closeAllPopup = () => {
          allPopup.dataset.open = 'false';
          document.body.style.overflow = '';
        };

        allToggle.addEventListener('click', () => {
          if (!isMobile()) return;
          openAllPopup();
        });
        allClose?.addEventListener('click', closeAllPopup);
        allPopup.addEventListener('click', (e) => {
          if (e.target === allPopup) closeAllPopup();
        });

        allApplyM?.addEventListener('click', () => {
          Object.entries(allMobileToDesktop).forEach(([mId, dId]) => {
            const mEl = document.getElementById(mId);
            const dEl = document.getElementById(dId);
            if (mEl && dEl) dEl.value = mEl.value;
          });
          closeAllPopup();
          loadAllTasks();
          const hasActive = ['filter-department', 'filter-site', 'filter-employee', 'filter-created-from', 'filter-created-to'].some((id) => {
            const el = document.getElementById(id);
            return el && el.value !== '';
          });
          const statusNotDefault = (els.filterStatus?.value || 'open') !== 'open';
          allToggle.classList.toggle('has-filters', hasActive || statusNotDefault);
        });

        allClearM?.addEventListener('click', () => {
          if (els.filterDepartment) els.filterDepartment.value = '';
          if (els.filterSite) els.filterSite.value = '';
          if (els.filterEmployee) els.filterEmployee.value = '';
          if (els.filterStatus) els.filterStatus.value = 'open';
          if (els.filterCreatedFrom) els.filterCreatedFrom.value = '';
          if (els.filterCreatedTo) els.filterCreatedTo.value = '';
          if (els.dateRangeCount) els.dateRangeCount.hidden = true;
          Object.keys(allMobileToDesktop).forEach((mId) => {
            const el = document.getElementById(mId);
            if (el) el.value = mId === 'filter-status-m' ? 'open' : '';
          });
          closeAllPopup();
          loadAllTasks();
          allToggle.classList.remove('has-filters');
        });
      }
    });

    // Clicking the text beside a checkpoint's tick box ticks or unticks it, the same as the box.
    // Used by the assign, accept and verification checkpoint popups. The recurring popup uses
    // <label> rows, which already work this way, so they are skipped here.
    __tfReadyFns.push(() => {
      if (_cpTextToggleBound) return;
      _cpTextToggleBound = true;
      document.addEventListener('click', (event) => {
        const item = event.target.closest?.('div.checkpoint-item');
        if (!item || event.target.closest('input, button, select, textarea, label, a')) return;
        const box = item.querySelector('input[type="checkbox"]');
        if (!box || box.disabled) return;
        box.checked = !box.checked;
        box.dispatchEvent(new Event('change', { bubbles: true }));
      });
    });

    // ─── FMS step tracker (Planned vs Actual per workflow step) ─────────────────
    let _fmsLastData = null;

    function fmsCell(step) {
      if (!step || step.status === 'NA') {
        return `<td class="fms-na">—</td><td class="fms-na">—</td><td class="fms-na">—</td><td class="fms-na">—</td>`;
      }
      const delay = step.delayHrs;
      let delayText = '—';
      if (delay != null) {
        const label = formatFmsDelay(delay);
        delayText = delay > 0
          ? `<span class="fms-delay-late">${label}</span>`
          : `<span class="fms-delay-early">${label}</span>`;
      }
      return `<td>${escapeHtml(fmtSheetDateTime(step.planned))}</td>
        <td>${escapeHtml(step.actual ? fmtSheetDateTime(step.actual) : '—')}</td>
        <td title="${escapeHtml(step.note || '')}"><span class="fms-pill fms-pill-${escapeHtml(step.status)}">${escapeHtml(step.status)}</span>${step.actor ? `<div class="fms-actor">${escapeHtml(step.actor)}</div>` : ''}${step.note ? `<div class="fms-actor fms-note">${escapeHtml(step.note)}</div>` : ''
        }</td>
        <td>${delayText}</td>`;
    }

    function fmsOverdueOrEarlyCell(hours) {
      const value = Number(hours);
      if (!Number.isFinite(value)) return '<td>—</td>';
      const cssClass = value > 0 ? 'fms-delay-late' : 'fms-delay-early';
      return `<td><span class="${cssClass}">${escapeHtml(formatFmsDelay(value))}</span></td>`;
    }

    function renderFmsSummary(data) {
      const el = document.getElementById('fmsSummary');
      if (!el) return;
      const steps = data.steps || [];
      const sum = data.summary || {};
      el.innerHTML = steps.map((s) => {
        const v = sum[s.key] || {};
        return `<div class="fms-step-card">
          <h4>${escapeHtml(s.label)}</h4>
          <div class="fms-step-nums">
            <span>On time <b>${v.done || 0}</b></span>
            <span>Delayed <b>${v.delayed || 0}</b></span>
            <span>Overdue <b>${v.overdue || 0}</b></span>
            <span>Waiting <b>${v.pending || 0}</b></span>
          </div>
        </div>`;
      }).join('');
    }

    function fillFmsFilters(rows) {
      const projSel = document.getElementById('fmsProject');
      const perSel = document.getElementById('fmsPerson');
      const uniq = (list) => [...new Map(list.filter((x) => x.id).map((x) => [String(x.id), x])).values()];
      if (projSel && !projSel.dataset.filled) {
        const projects = sortByLabel(uniq(rows.map((r) => ({ id: r.project_id, name: r.project }))));
        projSel.innerHTML = ['<option value="">All projects</option>']
          .concat(projects.map((p) => `<option value="${escapeHtml(String(p.id))}">${escapeHtml(p.name)}</option>`)).join('');
        projSel.dataset.filled = '1';
      }
      if (perSel && !perSel.dataset.filled) {
        const people = sortByLabel(uniq(rows.map((r) => ({ id: r.person_id, name: r.person }))));
        perSel.innerHTML = ['<option value="">All people</option>']
          .concat(people.map((p) => `<option value="${escapeHtml(String(p.id))}">${escapeHtml(p.name)}</option>`)).join('');
        perSel.dataset.filled = '1';
      }
    }

    async function loadFms() {
      const body = document.getElementById('fmsBody');
      if (!body) return;
      const exportButton = document.getElementById('fmsXlsBtn');
      _fmsLastData = null;
      if (exportButton) exportButton.disabled = true;
      const range = document.getElementById('fmsRange')?.value || 'month';
      const project = document.getElementById('fmsProject')?.value || '';
      const person = document.getElementById('fmsPerson')?.value || '';
      body.innerHTML = '<div class="empty-state">Building FMS sheet…</div>';
      try {
        const qs = new URLSearchParams({ range });
        if (project) qs.set('project', project);
        if (person) qs.set('person', person);
        const data = await api(`/tasks/fms?${qs.toString()}`);
        _fmsLastData = data;
        const rows = data.rows || [];
        const steps = data.steps || [];
        const summaryHeaders = [
          'RATING',
          'TOTAL HOURS ASSIGNED',
          'HOURS TAKEN BY EMPLOYEE',
          'OVERDUE / EARLY',
          'ORIGINAL TARGET DATE',
          'COMPLETED ON',
        ];
        fillFmsFilters(rows);
        renderFmsSummary(data);
        if (!rows.length) {
          body.innerHTML = '<div class="empty-state">No tasks in this range</div>';
          return;
        }
        if (exportButton) exportButton.disabled = false;
        // Returns the CSS class for a step's section color (used in both meta rows and step head)
        const fmsMetaCellClass = (s, i) => {
          if (s.key === 'updation')     return 'fms-meta-cell--updation';
          if (s.key === 'correction_1') return 'fms-meta-cell--correction';
          if (s.key === 'verification_1' || s.key === 'verification_2') return 'fms-meta-cell--verification';
          return i % 2 ? 'fms-meta-cell--alt' : '';
        };
        // Steps that get a LEAD TIME column — need a matching blank filler in meta rows
        const hasLeadTime = (s) => ['updation', 'correction_1', 'verification_1', 'verification_2'].includes(s.key);
        const metaRow = (key, cls) =>
          `<th class="fms-meta-label fms-sticky">${key}</th>` +
          '<th></th><th></th><th></th><th></th><th></th>' +
          steps.map((s, i) => {
            const sectionCls = fmsMetaCellClass(s, i);
            const contentCell = `<th class="fms-meta-cell ${sectionCls} ${cls}" colspan="4">${escapeHtml(s[key.toLowerCase()] || s.label)}</th>`;
            // Blank filler under LEAD TIME column — same section color, no text
            const leadTimeCell = hasLeadTime(s) ? `<th class="${sectionCls}"></th>` : '';
            return contentCell + leadTimeCell;
          }).join('') +
          summaryHeaders.map(() => '<th></th>').join('');
        const fmsStepHeadClass = (step, index) => {
          if (step.key === 'updation') return 'fms-step-head--updation';
          if (step.key === 'correction_1') return 'fms-step-head--correction';
          return index % 2 ? 'fms-step-head--alt' : '';
        };
        const stepHead = steps.map((s, i) =>
          `<th class="fms-step-head ${fmsStepHeadClass(s, i)}" colspan="4">${escapeHtml(s.label)}</th>` +
          (['updation', 'correction_1', 'verification_1', 'verification_2'].includes(s.key)
            ? `<th class="fms-id-head ${s.key === 'updation' ? 'fms-step-head--updation' : s.key === 'correction_1' ? 'fms-step-head--correction' : 'fms-step-head--verification'}" rowspan="2">LEAD TIME</th>`
            : '')
        ).join('');
        const subHead = steps.map((step) => {
          const sectionClass = step.key === 'updation'
            ? ' fms-sub-head--updation'
            : step.key === 'correction_1'
              ? ' fms-sub-head--correction'
              : '';
          return `<th class="fms-sub-head${sectionClass}">Planned</th><th class="fms-sub-head${sectionClass}">Actual</th><th class="fms-sub-head${sectionClass}">Status</th><th class="fms-sub-head${sectionClass}">Time Delay</th>`;
        }).join('');
        const tbody = rows.map((r) => `<tr>
          <td class="fms-sticky" title="${escapeHtml(r.description || '')}">${escapeHtml(fmtSheetDateTime(r.timestamp))}</td>
          <td>${escapeHtml(r.job_no)}</td>
          <td>${escapeHtml(r.project)}</td>
          <td title="${escapeHtml(r.description || '')}">${escapeHtml(r.work_type)}</td>
          <td>${escapeHtml(r.person)}</td>
          <td>${escapeHtml(r.total_hours_label || formatFmsHoursAndMinutes(r.total_hours_assigned || 0))}</td>
          ${steps.map((s) => `${fmsCell(r.steps?.[s.key])}${
            s.key === 'updation'
              ? `<td>${escapeHtml(formatFmsLeadTime(r.updation_lead_time_hrs))}</td>`
              : s.key === 'correction_1'
                ? `<td>${escapeHtml(formatFmsLeadTime(r.correction_lead_time_hrs))}</td>`
                : s.key === 'verification_1'
                  ? `<td>${escapeHtml(formatFmsLeadTime(r.verification_1_lead_time_hrs))}</td>`
                  : s.key === 'verification_2'
                    ? `<td>${escapeHtml(formatFmsLeadTime(r.verification_2_lead_time_hrs))}</td>`
                : ''
          }`).join('')}
          <td>${r.rating == null ? '—' : escapeHtml(`${Number(r.rating).toFixed(1)} / 5`)}</td>
          <td>${escapeHtml(formatFmsHoursAndMinutes(r.total_hours_assigned || 0))}</td>
          <td>${escapeHtml(formatFmsHoursAndMinutes(r.employee_hours_taken || 0))}</td>
          ${fmsOverdueOrEarlyCell(r.overdue_hours)}
          <td>${escapeHtml(r.original_target_date ? fmtSheetDateTime(r.original_target_date) : '—')}</td>
          <td>${escapeHtml(r.completed_on ? fmtSheetDateTime(r.completed_on) : '—')}</td>
        </tr>`).join('');

        body.innerHTML = `<div class="fms-wrap"><div class="fms-scroll">
          <table class="fms-table">
            <thead>
              <tr class="fms-meta-row">${metaRow('What', '')}</tr>
              <tr class="fms-meta-row">${metaRow('Who', '')}</tr>
              <tr class="fms-meta-row">${metaRow('How', '')}</tr>
              <tr class="fms-meta-row">${metaRow('Why', '')}</tr>
              <tr>
                <th class="fms-sticky fms-id-head" rowspan="2">Timestamp</th>
                <th class="fms-id-head" rowspan="2">JOB NO.</th>
                <th class="fms-id-head" rowspan="2">PROJECT NAME</th>
                <th class="fms-id-head" rowspan="2">WORK TYPE</th>
                <th class="fms-id-head" rowspan="2">PERSON</th>
                <th class="fms-id-head" rowspan="2">TOTAL HOURS</th>
                ${stepHead}
                ${summaryHeaders.map((header) => `<th class="fms-id-head" rowspan="2">${header}</th>`).join('')}
              </tr>
              <tr class="fms-sub-row">${subHead}</tr>
            </thead>
            <tbody>${tbody}</tbody>
          </table>
        </div></div>
        <p class="td-muted" style="margin-top:10px">${escapeHtml((data.from || '').slice(0, 10))} → ${escapeHtml((data.to || '').slice(0, 10))} · ${rows.length} tasks</p>`;
      } catch (err) {
        _fmsLastData = null;
        if (exportButton) exportButton.disabled = true;
        body.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
      }
    }

    async function downloadFmsExcel(data) {
      if (!data?.rows?.length) return showToast('Nothing to export yet', 'error');
      const ExcelJS = (await import('exceljs')).default;
      const { saveAs } = await import('file-saver');
      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'DIP TaskFlow';
      const worksheet = workbook.addWorksheet('FMS Tracker', {
        views: [{ state: 'frozen', xSplit: 1, ySplit: 6 }],
      });
      const steps = data.steps || [];
      const rows = data.rows;
      const colors = {
        meta: 'FFD9E8EE',
        metaLabel: 'FFC5DDE6',
        metaAlt: 'FFDCEBE1',
        idHead: 'FFFDE9D9',
        subHead: 'FFE8EEF4',
        border: 'FFC5CAD6',
        text: 'FF1F2937',
        muted: 'FF9CA3AF',
        actor: 'FF1D4ED8',
        delay: 'FFB91C1C',
        early: 'FF15803D',
        updation: 'FFDBEAFE',
        updationText: 'FF1D4ED8',
        correction: 'FFF3E8FF',
        correctionText: 'FF7E22CE',
      };
      const border = {
        top: { style: 'thin', color: { argb: colors.border } },
        left: { style: 'thin', color: { argb: colors.border } },
        bottom: { style: 'thin', color: { argb: colors.border } },
        right: { style: 'thin', color: { argb: colors.border } },
      };
      const paint = (cell, fill, fontColor = colors.text, options = {}) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
        cell.font = {
          name: 'Calibri',
          size: options.size || 10,
          bold: Boolean(options.bold),
          color: { argb: fontColor },
        };
        cell.alignment = {
          vertical: options.vertical || 'middle',
          horizontal: options.horizontal || 'left',
          wrapText: true,
        };
        cell.border = border;
      };
      const setHeader = (row, column, value, fill, color, options = {}) => {
        const cell = row.getCell(column);
        cell.value = value;
        paint(cell, fill, color, { bold: true, ...options });
        return cell;
      };
      const leadTimeStepKeys = ['updation', 'correction_1', 'verification_1', 'verification_2'];
      const stepColumns = {};
      const leadTimeColumns = {};
      let nextColumn = 7;
      steps.forEach((step) => {
        stepColumns[step.key] = nextColumn;
        nextColumn += 4;
        if (leadTimeStepKeys.includes(step.key)) {
          leadTimeColumns[step.key] = nextColumn;
          nextColumn += 1;
        }
      });
      const summaryHeaders = [
        'RATING',
        'TOTAL HOURS ASSIGNED',
        'HOURS TAKEN BY EMPLOYEE',
        'OVERDUE / EARLY',
        'ORIGINAL TARGET DATE',
        'COMPLETED ON',
      ];
      const summaryColumnStart = nextColumn;
      const stepColumn = (key) => stepColumns[key];

      worksheet.columns = [
        { width: 23 }, { width: 15 }, { width: 24 }, { width: 24 },
        { width: 20 }, { width: 16 },
        ...steps.flatMap((step) => [
          { width: 23 }, { width: 23 }, { width: 25 }, { width: 15 },
          ...(leadTimeStepKeys.includes(step.key) ? [{ width: 15 }] : []),
        ]),
        { width: 12 }, { width: 18 }, { width: 18 }, { width: 16 }, { width: 23 }, { width: 23 },
      ];

      [
        ['What', 'what'],
        ['Who', 'who'],
        ['How', 'how'],
        ['Why', 'why'],
      ].forEach(([label, key]) => {
        const row = worksheet.addRow([]);
        row.height = 25;
        setHeader(row, 1, label, colors.metaLabel, 'FF115E59', { horizontal: 'left', size: 9 });
        for (let column = 2; column <= 6; column += 1) {
          setHeader(row, column, '', colors.meta, 'FF134E4A', { size: 9 });
        }
        steps.forEach((step, index) => {
          const firstColumn = stepColumn(step.key);
          const fill = index % 2 ? colors.metaAlt : colors.meta;
          const color = index % 2 ? 'FF14532D' : 'FF134E4A';
          const metaFill = step.key === 'updation'
            ? colors.updation
            : step.key === 'correction_1'
              ? colors.correction
              : fill;
          const metaColor = step.key === 'updation'
            ? colors.updationText
            : step.key === 'correction_1'
              ? colors.correctionText
              : color;
          worksheet.mergeCells(row.number, firstColumn, row.number, firstColumn + 3);
          setHeader(row, firstColumn, step[key] || step.label, metaFill, metaColor, { size: 9 });
          for (let column = firstColumn + 1; column <= firstColumn + 3; column += 1) {
            paint(row.getCell(column), metaFill, metaColor, { bold: true, size: 9 });
          }
          if (leadTimeColumns[step.key]) {
            setHeader(row, leadTimeColumns[step.key], '', metaFill, metaColor, { size: 9 });
          }
        });
        summaryHeaders.forEach((_, index) => {
          setHeader(row, summaryColumnStart + index, '', colors.meta, 'FF134E4A', { size: 9 });
        });
      });

      const groupRow = worksheet.addRow([]);
      groupRow.height = 30;
      const subRow = worksheet.addRow([]);
      subRow.height = 25;
      const identityHeaders = ['Timestamp', 'JOB NO.', 'PROJECT NAME', 'WORK TYPE', 'PERSON', 'TOTAL HOURS'];
      identityHeaders.forEach((header, index) => {
        worksheet.mergeCells(groupRow.number, index + 1, groupRow.number + 1, index + 1);
        setHeader(groupRow, index + 1, header, colors.idHead, 'FF7C2D12', { horizontal: 'center' });
        paint(worksheet.getRow(groupRow.number + 1).getCell(index + 1), colors.idHead, 'FF7C2D12', { bold: true });
      });
      steps.forEach((step, index) => {
        const firstColumn = stepColumn(step.key);
        const fill = step.key === 'updation'
          ? colors.updation
          : step.key === 'correction_1'
            ? colors.correction
            : (index % 2 ? colors.metaAlt : colors.idHead);
        const color = step.key === 'updation'
          ? colors.updationText
          : step.key === 'correction_1'
            ? colors.correctionText
            : (index % 2 ? 'FF14532D' : 'FF7C2D12');
        worksheet.mergeCells(groupRow.number, firstColumn, groupRow.number, firstColumn + 3);
        setHeader(groupRow, firstColumn, step.label, fill, color, { horizontal: 'center' });
        for (let column = firstColumn + 1; column <= firstColumn + 3; column += 1) {
          paint(groupRow.getCell(column), fill, color, { bold: true });
        }
        const leadTimeColumn = leadTimeColumns[step.key];
        if (leadTimeColumn) {
          worksheet.mergeCells(groupRow.number, leadTimeColumn, groupRow.number + 1, leadTimeColumn);
          const leadFill = step.key === 'updation'
            ? colors.updation
            : step.key === 'correction_1'
              ? colors.correction
              : colors.metaAlt;
          const leadColor = step.key === 'updation'
            ? colors.updationText
            : step.key === 'correction_1'
              ? colors.correctionText
              : 'FF14532D';
          setHeader(groupRow, leadTimeColumn, 'LEAD TIME', leadFill, leadColor, { horizontal: 'center' });
          paint(worksheet.getRow(groupRow.number + 1).getCell(leadTimeColumn), leadFill, leadColor, { bold: true });
        }
      });
      summaryHeaders.forEach((header, index) => {
        const column = summaryColumnStart + index;
        worksheet.mergeCells(groupRow.number, column, groupRow.number + 1, column);
        setHeader(groupRow, column, header, colors.idHead, 'FF7C2D12', { horizontal: 'center', size: 9 });
        paint(worksheet.getRow(groupRow.number + 1).getCell(column), colors.idHead, 'FF7C2D12', { bold: true });
      });

      steps.forEach((step) => {
        const firstColumn = stepColumn(step.key);
        const subFill = step.key === 'updation'
          ? colors.updation
          : step.key === 'correction_1'
            ? colors.correction
            : colors.subHead;
        const subColor = step.key === 'updation'
          ? colors.updationText
          : step.key === 'correction_1'
            ? colors.correctionText
            : 'FF334155';
        ['Planned', 'Actual', 'Status', 'Time Delay'].forEach((label, offset) => {
          setHeader(subRow, firstColumn + offset, label, subFill, subColor, {
            horizontal: 'center',
            size: 9,
          });
        });
      });

      rows.forEach((item) => {
        const row = worksheet.addRow([]);
        const leadTime = item.total_hours_label || formatFmsHoursAndMinutes(item.total_hours_assigned || 0);
        const identity = [
          fmtSheetDateTime(item.timestamp),
          item.job_no || '',
          item.project || '',
          item.work_type || '',
          item.person || '',
          leadTime,
        ];
        row.height = 40;
        identity.forEach((value, index) => {
          const cell = row.getCell(index + 1);
          cell.value = value;
          paint(cell, index === 0 ? 'FFFAFBFF' : 'FFFFFFFF', colors.text, {
            horizontal: index === 6 ? 'center' : 'left',
            vertical: 'top',
          });
        });
        steps.forEach((step) => {
          const firstColumn = stepColumn(step.key);
          const value = item.steps?.[step.key];
          const leadTimeColumn = leadTimeColumns[step.key];
          const leadTimeHours = step.key === 'updation'
            ? item.updation_lead_time_hrs
            : step.key === 'correction_1'
              ? item.correction_lead_time_hrs
              : step.key === 'verification_1'
                ? item.verification_1_lead_time_hrs
                : step.key === 'verification_2'
                  ? item.verification_2_lead_time_hrs
              : null;
          if (!value || value.status === 'NA') {
            for (let offset = 0; offset < 4; offset += 1) {
              const cell = row.getCell(firstColumn + offset);
              cell.value = '—';
              paint(cell, 'FFFFFFFF', colors.muted, { horizontal: 'center' });
            }
            if (leadTimeColumn) {
              const cell = row.getCell(leadTimeColumn);
              cell.value = formatFmsLeadTime(leadTimeHours);
              paint(cell, 'FFFFFFFF', colors.text, { horizontal: 'center' });
            }
            return;
          }

          const plannedCell = row.getCell(firstColumn);
          plannedCell.value = fmtSheetDateTime(value.planned);
          paint(plannedCell, 'FFFFFFFF', colors.text, { vertical: 'top' });

          const actualCell = row.getCell(firstColumn + 1);
          actualCell.value = value.actual ? fmtSheetDateTime(value.actual) : '—';
          paint(actualCell, 'FFFFFFFF', value.actual ? colors.text : colors.muted, { vertical: 'top' });

          const statusColors = {
            Done: ['FFDCFCE7', 'FF15803D'],
            Delayed: ['FFFEE2E2', 'FFB91C1C'],
            Overdue: ['FFFEF3C7', 'FFB45309'],
            Pending: ['FFE5E7EB', 'FF4B5563'],
          };
          const [statusFill, statusColor] = statusColors[value.status] || ['FFF3F4F6', 'FF4B5563'];
          const statusCell = row.getCell(firstColumn + 2);
          const richText = [];
          if (value.status) richText.push({ text: String(value.status), options: { bold: true, color: { argb: statusColor } } });
          if (value.actor) richText.push({ text: `${richText.length ? '\n' : ''}${value.actor}`, options: { bold: true, color: { argb: colors.actor } } });
          if (value.note) richText.push({ text: `${richText.length ? '\n' : ''}${value.note}`, options: { color: { argb: colors.actor } } });
          statusCell.value = richText.length ? { richText } : '—';
          paint(statusCell, statusFill, statusColor, { vertical: 'top' });

          const delayCell = row.getCell(firstColumn + 3);
          let delayText = '—';
          let delayColor = colors.muted;
          if (value.delayHrs != null) {
            delayText = formatFmsDelay(value.delayHrs);
            delayColor = value.delayHrs > 0 ? colors.delay : colors.early;
          }
          delayCell.value = delayText;
          paint(delayCell, 'FFFFFFFF', delayColor, { bold: value.delayHrs != null, horizontal: 'center' });
          if (leadTimeColumn) {
            const cell = row.getCell(leadTimeColumn);
            cell.value = formatFmsLeadTime(leadTimeHours);
            paint(cell, 'FFFFFFFF', colors.text, { horizontal: 'center' });
          }
        });
        const summaryValues = [
          item.rating == null ? '—' : `${Number(item.rating).toFixed(1)} / 5`,
          formatFmsHoursAndMinutes(item.total_hours_assigned || 0),
          formatFmsHoursAndMinutes(item.employee_hours_taken || 0),
          formatFmsDelay(item.overdue_hours || 0),
          item.original_target_date ? fmtSheetDateTime(item.original_target_date) : '—',
          item.completed_on ? fmtSheetDateTime(item.completed_on) : '—',
        ];
        summaryValues.forEach((value, index) => {
          const cell = row.getCell(summaryColumnStart + index);
          cell.value = value;
          const summaryColor = index === 3
            ? (Number(item.overdue_hours) > 0 ? colors.delay : colors.early)
            : (value === '—' ? colors.muted : colors.text);
          paint(cell, 'FFFFFFFF', summaryColor, {
            horizontal: index <= 3 ? 'center' : 'left',
            vertical: 'top',
          });
        });
      });

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      saveAs(blob, `fms-tracker-${(data.from || '').slice(0, 10)}.xlsx`);
    }

    document.getElementById('fmsGenBtn')?.addEventListener('click', () => loadFms());
    document.getElementById('fmsRange')?.addEventListener('change', () => loadFms());
    document.getElementById('fmsProject')?.addEventListener('change', () => loadFms());
    document.getElementById('fmsPerson')?.addEventListener('change', () => loadFms());
    const fmsExportButton = document.getElementById('fmsXlsBtn');
    if (fmsExportButton) {
      const cleanExportButton = fmsExportButton.cloneNode(true);
      fmsExportButton.replaceWith(cleanExportButton);
      cleanExportButton.onclick = async () => {
        if (cleanExportButton.disabled) return;
        cleanExportButton.disabled = true;
        try {
          await downloadFmsExcel(_fmsLastData);
        } catch (err) {
          showToast(err.message || 'Failed to create Excel export', 'error');
        } finally {
          cleanExportButton.disabled = !_fmsLastData?.rows?.length;
        }
      };
    }

    // ─── DIP AI Bot ─────────────────────────────────────────────────────────────
    // Bot answers arrive as plain text with SECTION HEADINGS, "• bullet" lines and
    // "  Label: value" detail lines. Turn that into readable blocks instead of a
    // wall of <br>s.
    function stripBotMd(s) {
      return String(s || '')
        .replace(/```[\s\S]*?```/g, (m) => m.replace(/```/g, ''))
        .replace(/\*\*(.+?)\*\*/g, '$1')
        .replace(/__(.+?)__/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
    }
    function isBotHeading(trimmed) {
      if (/^[•*\u2022-]/.test(trimmed) || /^\d+[.)]\s+/.test(trimmed)) return false;
      if (/^#{1,3}\s+/.test(trimmed)) return true;
      if (/^\*\*.+\*\*$/.test(trimmed)) return true;
      // OVERDUE — Charmy Desai (5)  /  TASK COUNTS  /  DELEGATED OVERDUE (12)
      if (
        /^[A-Z][A-Z0-9 /&()]{1,48}( — | —|- |:|\s*\(|$)/.test(trimmed) &&
        trimmed.length < 90
      ) {
        return true;
      }
      return false;
    }
    function renderBotAnswer(text) {
      const raw = stripBotMd(String(text || '').replace(/\r/g, ''));
      const out = [];
      let list = [];
      const flushList = () => {
        if (list.length) {
          out.push(`<ul class="bot-list">${list.join('')}</ul>`);
          list = [];
        }
      };
      const attachKv = (label, value) => {
        if (list.length) {
          list[list.length - 1] = list[list.length - 1].replace(
            /<\/li>$/,
            `<span class="bot-kv"><em>${escapeHtml(label)}</em> ${escapeHtml(value)}</span></li>`
          );
          return true;
        }
        return false;
      };
      raw.split('\n').forEach((lineRaw) => {
        const line = lineRaw.replace(/\s+$/, '');
        const trimmed = line.trim();
        if (!trimmed) {
          flushList();
          return;
        }
        const headingText = trimmed.replace(/^#{1,3}\s+/, '').replace(/^\*\*(.+)\*\*$/, '$1');
        if (isBotHeading(trimmed)) {
          flushList();
          out.push(`<div class="bot-heading">${escapeHtml(headingText)}</div>`);
          return;
        }
        if (/^[•*\u2022-]\s+/.test(trimmed) || /^\d+[.)]\s+/.test(trimmed)) {
          const body = trimmed.replace(/^[•*\u2022-]\s+/, '').replace(/^\d+[.)]\s+/, '');
          const parts = body.split('|').map((p) => p.trim()).filter(Boolean);
          const inner = parts.length > 1
            ? `<strong>${escapeHtml(parts[0])}</strong>` +
            parts.slice(1).map((p) => `<span class="bot-chip">${escapeHtml(p)}</span>`).join('')
            : escapeHtml(body);
          list.push(`<li>${inner}</li>`);
          return;
        }
        const kv = /^([A-Za-z][A-Za-z0-9 \/]{1,28}):\s*(.+)$/.exec(trimmed);
        if (kv) {
          if (!attachKv(kv[1], kv[2])) {
            flushList();
            out.push(`<p class="bot-line bot-kv-line"><em>${escapeHtml(kv[1])}</em> ${escapeHtml(kv[2])}</p>`);
          }
          return;
        }
        if (/^\([^)]+\)$/.test(trimmed) || /^none\.?$/i.test(trimmed)) {
          if (list.length) {
            list.push(`<li class="bot-empty">${escapeHtml(trimmed)}</li>`);
          } else {
            out.push(`<p class="bot-line bot-empty">${escapeHtml(trimmed)}</p>`);
          }
          return;
        }
        flushList();
        out.push(`<p class="bot-line">${escapeHtml(trimmed)}</p>`);
      });
      flushList();
      return out.join('') || `<p class="bot-line">${escapeHtml(raw)}</p>`;
    }

    function appendBotBubble(who, text, downloads) {
      const log = document.getElementById('botChatLog');
      if (!log) return;
      const div = document.createElement('div');
      div.className = `bot-bubble ${who === 'you' ? 'bot-bubble-you' : 'bot-bubble-bot'}`;
      const body = who === 'you'
        ? `<div class="bot-bubble-body">${escapeHtml(text).replace(/\n/g, '<br>')}</div>`
        : `<div class="bot-bubble-body bot-rich">${renderBotAnswer(text)}</div>`;
      div.innerHTML = `<div class="bot-bubble-who">${who === 'you' ? 'You' : '<img src="/logo192.png" alt="" class="bot-bubble-who__dp" width="16" height="16" /> DIP Bot'}</div>${body}`;
      if (who !== 'you' && Array.isArray(downloads) && downloads.length) {
        const bar = document.createElement('div');
        bar.className = 'bot-downloads';
        downloads.forEach((d) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'primary-btn primary-btn-inline';
          btn.textContent = `Download ${d.label || d.filename || 'report'}`;
          btn.addEventListener('click', () => {
            const blob = new Blob([d.html || ''], { type: 'text/html;charset=utf-8' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = d.filename || 'report.html';
            a.click();
            URL.revokeObjectURL(a.href);
          });
          bar.appendChild(btn);
        });
        div.appendChild(bar);
      }
      log.appendChild(div);
      log.scrollTop = log.scrollHeight;
    }

    async function loadAiBot() {
      bindBotAskForm();
      const log = document.getElementById('botChatLog');
      if (log && !log.dataset.ready) {
        log.dataset.ready = '1';
        try {
          const hist = await api('/bot/qa').catch(() => []);
          if (Array.isArray(hist) && hist.length) {
            hist.forEach((row) => {
              if (row.question) appendBotBubble('you', row.question);
              if (row.answer) appendBotBubble('bot', row.answer);
            });
          } else {
            appendBotBubble('bot', 'DIP Bot. Ask one thing — overdue, a name, leave, attendance, or tickets. Offer letter and Experience letter are the buttons above.');
          }
        } catch (_) {
          appendBotBubble('bot', 'DIP Bot. Ask one thing — overdue, a name, leave, or tickets. Offer letter and Experience letter are the buttons above.');
        }
      }
      const pending = String(window.__tfPendingAiPrompt || '').trim();
      if (pending) {
        window.__tfPendingAiPrompt = '';
        const input = document.getElementById('botAskInput');
        const form = document.getElementById('botAskForm');
        if (input && form) {
          input.value = pending;
          form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        }
      }
    }

    function openBotLetter(tabKey) {
      const kind = tabKey === 'letter-exp' ? 'exp' : 'offer';
      window.dispatchEvent(new CustomEvent('dip-bot-letter', { detail: kind }));
    }

    function letterTabFromQuestion(q) {
      const s = String(q || '').toLowerCase();
      if (/\b(offer)\b/.test(s) && /\bletter\b/.test(s)) return 'letter-offer';
      if (/\b(exp|experience)\b/.test(s) && /\b(letter|cert|certificate)\b/.test(s)) return 'letter-exp';
      return '';
    }

    function bindBotAskForm() {
      const form = document.getElementById('botAskForm');
      if (!form) return;
      // Re-bind when React remounts the DOM (old window._botAskBound left the new form dead).
      if (form.dataset.botAskBound === '1') return;
      form.dataset.botAskBound = '1';
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const input = document.getElementById('botAskInput');
        const q = (input?.value || '').trim();
        if (!q) return;
        const letterTab = letterTabFromQuestion(q);
        if (letterTab) {
          appendBotBubble('you', q);
          if (input) input.value = '';
          appendBotBubble('bot', letterTab === 'letter-exp'
            ? 'Experience letter form is open above.'
            : 'Offer letter form is open above.');
          openBotLetter(letterTab);
          return;
        }
        appendBotBubble('you', q);
        if (input) input.value = '';
        const askBtn = form.querySelector('button[type="submit"]');
        if (askBtn) askBtn.disabled = true;
        appendBotBubble('bot', 'Thinking…');
        const log = document.getElementById('botChatLog');
        const thinking = log?.lastElementChild;
        try {
          const res = await api('/bot/ask', { method: 'POST', body: { question: q } });
          if (thinking) thinking.remove();
          appendBotBubble('bot', res.answer || 'No answer', res.downloads);
        } catch (err) {
          if (thinking) thinking.remove();
          appendBotBubble('bot', err.message || 'Error');
        } finally {
          if (askBtn) askBtn.disabled = false;
        }
      });
    }
    bindBotAskForm();

    // ─── Team chat (WhatsApp-style store + unread + video) ─────────────────────
    let _activeChatRoom = null;
    let _activeChatTitle = '';
    let _chatPollTimer = null;

    function formatChatTime(iso) {
      if (!iso) return '';
      try {
        const d = new Date(iso);
        return d.toLocaleString(undefined, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
      } catch (_) {
        return '';
      }
    }

    function previewText(msg) {
      if (!msg) return 'No messages yet';
      if (msg.msg_type === 'mom') return '📝 MoM';
      if (msg.msg_type === 'meeting' || msg.meeting_url) return '📹 Video meeting';
      return String(msg.body || '').replace(/\s+/g, ' ').slice(0, 48);
    }

    function renderChatMessage(m) {
      const mine = String(m.sender_id) === String(state.user.id);
      const div = document.createElement('div');
      div.className = `bot-bubble ${mine ? 'bot-bubble-you' : 'bot-bubble-bot'}`;
      const who = m.is_bot ? 'Bot' : m.sender?.full_name || (mine ? 'You' : 'User');
      const meetUrl = m.meeting_url || (String(m.body || '').match(/https:\/\/meet\.jit\.si\/[^\s]+/) || [])[0];
      let bodyHtml;
      if (m.msg_type === 'mom') {
        const lines = String(m.body || 'Minutes of Meeting').split('\n');
        const head = lines.slice(0, 2).join('\n');
        const rest = lines.slice(2).join('\n').trim();
        bodyHtml = `<div class="chat-meeting-card chat-mom-card">
          <div class="chat-mom-head">${escapeHtml(head).replace(/\n/g, '<br>')}</div>
          ${rest ? `<div class="bot-bubble-body chat-mom-body">${escapeHtml(rest).replace(/\n/g, '<br>')}</div>` : ''}
          <button type="button" class="primary-btn primary-btn-inline js-open-mom" data-meet-url="${escapeHtml(meetUrl || '')}" data-mom-title="${escapeHtml(lines[1] || lines[0] || '')}">Open MoM</button>
        </div>`;
      } else if (m.msg_type === 'meeting' || meetUrl) {
        bodyHtml = `<div class="chat-meeting-card">
          <div>${escapeHtml((m.body || 'Video meeting').split('\n')[0])}</div>
          <div class="chat-meeting-actions">
            <button type="button" class="primary-btn primary-btn-inline js-join-meet" data-meet-url="${escapeHtml(meetUrl || '')}">Join video</button>
            <button type="button" class="action-btn action-start js-open-mom" data-meet-url="${escapeHtml(meetUrl || '')}">View MoM</button>
          </div>
        </div>`;
      } else {
        bodyHtml = `<div class="bot-bubble-body">${escapeHtml(m.body).replace(/\n/g, '<br>')}</div>`;
      }
      div.innerHTML = `<div class="bot-bubble-who">${escapeHtml(who)}</div>${bodyHtml}<div class="chat-msg-meta">${escapeHtml(formatChatTime(m.created_at))}</div>`;
      return div;
    }

    async function openMomFromChat(meetUrl, titleHint) {
      try {
        const rows = await api('/bot/meetings');
        let hit = null;
        if (meetUrl) hit = (rows || []).find((m) => String(m.meeting_url || '') === String(meetUrl));
        if (!hit && titleHint) {
          const t = String(titleHint).trim().toLowerCase();
          hit = (rows || []).find((m) => String(m.title || '').trim().toLowerCase() === t);
        }
        if (!hit) {
          showToast('MoM not found yet — start video from Team chat first', 'error');
          return;
        }
        switchView('meetings');
        await loadMeetings();
        openMomEditor(hit);
      } catch (err) {
        showToast(err.message || 'Could not open MoM', 'error');
      }
    }

    let _jitsiWin = null;
    let _meetUrl = null;
    let _meetRecog = null;
    let _meetMomId = null;
    let _meetKeepListening = false;
    let _meetFlushTimer = null;
    let _meetPending = '';
    let _meetRecorder = null;
    let _meetStream = null;

    async function resolveMomIdForUrl(meetUrl) {
      if (!meetUrl) return null;
      try {
        const rows = await api('/bot/meetings');
        const hit = (rows || []).find((m) => String(m.meeting_url || '') === String(meetUrl));
        return hit?.id || null;
      } catch (_) {
        return null;
      }
    }

    function setMeetCaptionStatus(text) {
      const el = document.getElementById('meetCaptionStatus');
      if (el) el.textContent = text;
    }

    function appendLiveCaptionLine(line) {
      const pre = document.getElementById('meetLiveCaption');
      if (!pre) return;
      pre.textContent = `${pre.textContent}${pre.textContent ? '\n' : ''}${line}`.split('\n').slice(-12).join('\n');
      pre.scrollTop = pre.scrollHeight;
    }

    async function flushMeetCaptions() {
      const chunk = _meetPending.trim();
      _meetPending = '';
      if (!chunk || !_meetMomId) return;
      try {
        await api(`/bot/meetings/${_meetMomId}/transcript`, { method: 'POST', body: { chunk } });
      } catch (err) {
        console.warn('MoM caption:', err.message);
      }
    }

    function stopCallAudioBackup() {
      try { _meetRecorder?.stop(); } catch (_) { }
      _meetRecorder = null;
      try { _meetStream?.getTracks().forEach((t) => t.stop()); } catch (_) { }
      _meetStream = null;
    }

    async function startCallAudioBackup(momId) {
      stopCallAudioBackup();
      if (!momId || !navigator.mediaDevices?.getUserMedia) return;
      try {
        _meetStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (_) {
        setMeetCaptionStatus('Allow microphone so spoken words can be written to MoM');
        return;
      }
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm';
      let rec;
      try {
        rec = new MediaRecorder(_meetStream, { mimeType: mime });
      } catch (_) {
        rec = new MediaRecorder(_meetStream);
      }
      rec.ondataavailable = async (ev) => {
        if (!ev.data || ev.data.size < 2500 || !_meetMomId) return;
        const fd = new FormData();
        fd.append('audio', ev.data, 'chunk.webm');
        try {
          const res = await api(`/bot/meetings/${_meetMomId}/transcribe-audio`, { method: 'POST', body: fd, isForm: true });
          if (res?.text) appendLiveCaptionLine(`${state.user?.full_name || 'You'}: ${res.text}`);
        } catch (_) { }
      };
      rec.start(12000);
      _meetRecorder = rec;
    }

    function stopCallCaptions() {
      _meetKeepListening = false;
      if (_meetFlushTimer) {
        clearInterval(_meetFlushTimer);
        _meetFlushTimer = null;
      }
      try { _meetRecog?.stop(); } catch (_) { }
      _meetRecog = null;
      flushMeetCaptions();
      stopCallAudioBackup();
    }

    async function startCallCaptions(momId) {
      stopCallCaptions();
      _meetMomId = momId;
      if (!momId) {
        setMeetCaptionStatus('MoM not linked — spoken words will not be saved');
        return;
      }
      await startCallAudioBackup(momId);
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) {
        setMeetCaptionStatus('Keep this tab open — microphone audio is being saved to MoM');
        return;
      }
      _meetKeepListening = true;
      _meetPending = '';
      const rec = new SR();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = navigator.language || 'en-IN';
      rec.onresult = (ev) => {
        let finals = '';
        for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
          const t = ev.results[i][0]?.transcript || '';
          if (ev.results[i].isFinal) finals += ` ${t}`;
        }
        const piece = finals.replace(/\s+/g, ' ').trim();
        if (piece) {
          _meetPending = `${_meetPending} ${piece}`.trim();
          appendLiveCaptionLine(`${state.user?.full_name || 'You'}: ${piece}`);
        }
      };
      rec.onerror = () => { };
      rec.onend = () => {
        if (_meetKeepListening) {
          try { rec.start(); } catch (_) { }
        }
      };
      _meetRecog = rec;
      try {
        rec.start();
        setMeetCaptionStatus('Listening here — keep this tab open. Speech goes into MoM.');
      } catch (_) {
        setMeetCaptionStatus('Allow microphone so spoken words can be written to MoM');
      }
      _meetFlushTimer = setInterval(flushMeetCaptions, 4000);
    }

    async function closeInAppMeeting(goToMom) {
      const momId = _meetMomId;
      stopCallCaptions();
      _meetUrl = null;
      const overlay = document.getElementById('meetOverlay');
      if (overlay) overlay.hidden = true;
      if (goToMom && momId) {
        switchView('meetings');
        try {
          const rows = await api('/bot/meetings');
          const m = (rows || []).find((r) => String(r.id) === String(momId));
          if (m) openMomEditor(m);
        } catch (_) { }
      }
    }

    function launchJitsiWindow(meetUrl) {
      if (!meetUrl) return;
      try {
        _jitsiWin = window.open(meetUrl, 'dip-jitsi-call', 'noopener,noreferrer');
      } catch (_) {
        _jitsiWin = null;
      }
      if (!_jitsiWin) window.open(meetUrl, '_blank', 'noopener,noreferrer');
    }

    async function openInAppMeeting(meetUrl, momId) {
      const overlay = document.getElementById('meetOverlay');
      if (!overlay) {
        window.open(meetUrl, '_blank', 'noopener,noreferrer');
        return;
      }
      _meetUrl = meetUrl;
      overlay.hidden = false;
      const cap = document.getElementById('meetLiveCaption');
      if (cap) cap.textContent = '';
      setMeetCaptionStatus('Opening Jitsi in a new window… keep this tab open for MoM');
      const linkedMom = momId || (await resolveMomIdForUrl(meetUrl));
      await startCallCaptions(linkedMom);
      launchJitsiWindow(meetUrl);
    }

    if (!window._meetOverlayBound) {
      window._meetOverlayBound = true;
      document.getElementById('meetEndMomBtn')?.addEventListener('click', () => closeInAppMeeting(true));
      document.getElementById('meetCloseBtn')?.addEventListener('click', () => closeInAppMeeting(false));
      document.getElementById('meetOpenCallBtn')?.addEventListener('click', () => {
        if (_meetUrl) launchJitsiWindow(_meetUrl);
      });
      document.getElementById('meetNoticeClose')?.addEventListener('click', () => {
        const n = document.getElementById('meetJitsiNotice');
        if (n) n.hidden = true;
      });
      document.getElementById('chatMsgLog')?.addEventListener('click', async (e) => {
        const momBtn = e.target.closest?.('.js-open-mom');
        if (momBtn) {
          await openMomFromChat(momBtn.dataset.meetUrl || '', momBtn.dataset.momTitle || '');
          return;
        }
        const btn = e.target.closest?.('.js-join-meet');
        if (!btn) return;
        const url = btn.dataset.meetUrl;
        if (!url) return;
        await openInAppMeeting(url, null);
      });
    }

    function stopChatPoll() {
      if (_chatPollTimer) {
        clearInterval(_chatPollTimer);
        _chatPollTimer = null;
      }
    }

    function startChatPoll() {
      stopChatPoll();
      _chatPollTimer = setInterval(async () => {
        if (state.activeView !== 'team-chat' || !_activeChatRoom) return;
        try {
          const msgs = await api(`/bot/chats/${_activeChatRoom}/messages`);
          const log = document.getElementById('chatMsgLog');
          if (!log) return;
          const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
          log.innerHTML = '';
          (msgs || []).forEach((m) => log.appendChild(renderChatMessage(m)));
          if (atBottom) log.scrollTop = log.scrollHeight;
          await loadTeamChatRoomsOnly();
          const chatUnread = await api('/bot/chats/unread-total').catch(() => ({ total: 0 }));
          setNavBadge('team-chat', chatUnread?.total || 0);
        } catch (_) { }
      }, 8000);
    }

    async function loadTeamChatRoomsOnly() {
      const list = document.getElementById('chatRoomList');
      if (!list) return;
      try {
        const rooms = await api('/bot/chats');
        list.innerHTML = '';
        if (!(rooms || []).length) {
          list.innerHTML = '<div class="empty-state" style="padding:8px;font-size:0.82rem">No chats yet — pick a colleague and Start chat.</div>';
          return;
        }
        (rooms || []).forEach((r) => {
          const unread = Number(r.unread_count || 0);
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.dataset.roomId = r.id;
          btn.className =
            'chat-room-btn' +
            (_activeChatRoom === r.id ? ' active' : '') +
            (unread > 0 && _activeChatRoom !== r.id ? ' has-unread' : '');
          btn.innerHTML = `
            <span class="chat-room-btn-title">${escapeHtml(r.title || r.kind)} <span class="chat-kind-tag">${r.kind === 'project' ? 'Group' : (r.kind === 'team' || /team group/i.test(r.title || '') ? 'Team' : 'DM')}</span></span>
            ${unread > 0 && _activeChatRoom !== r.id ? `<span class="chat-unread-badge">${unread > 99 ? '99+' : unread}</span>` : ''}
            <span class="chat-room-btn-preview">${escapeHtml(previewText(r.last_message))}</span>
          `;
          btn.addEventListener('click', () => openChatRoom(r));
          list.appendChild(btn);
        });
      } catch (_) { }
    }

    async function loadTeamChat() {
      const list = document.getElementById('chatRoomList');
      startChatPoll();
      try {
        let rooms = [];
        let directory = [];
        try {
          rooms = await api('/bot/chats');
        } catch (err) {
          const msg = err?.message || String(err);
          if (list) {
            list.innerHTML = `<div class="empty-state" style="padding:12px;font-size:0.85rem">No chats yet — pick a colleague and Start chat.</div>`;
          }
          if (msg && !/run backend\/sql/i.test(msg)) showToast(msg, 'error');
          return;
        }
        try {
          directory = await api('/bot/directory');
        } catch (_) {
          directory = [];
        }
        const peer = document.getElementById('chatPeerSelect');
        if (peer) {
          peer.innerHTML = '<option value="">Select colleague…</option>';
          (directory || []).forEach((u) => {
            const opt = document.createElement('option');
            opt.value = u.id;
            opt.textContent = `${u.full_name}${u.department ? ` · ${u.department}` : ''}`;
            peer.appendChild(opt);
          });
        }
        if (list) {
          list.innerHTML = '';
          if (!(rooms || []).length) {
            list.innerHTML = '<div class="empty-state" style="padding:8px;font-size:0.82rem">No chats yet — pick a colleague and Start chat.</div>';
          }
          (rooms || []).forEach((r) => {
            const unread = Number(r.unread_count || 0);
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.dataset.roomId = r.id;
            btn.className =
              'chat-room-btn' +
              (_activeChatRoom === r.id ? ' active' : '') +
              (unread > 0 && _activeChatRoom !== r.id ? ' has-unread' : '');
            btn.innerHTML = `
              <span class="chat-room-btn-title">${escapeHtml(r.title || r.kind)} <span class="chat-kind-tag">${r.kind === 'project' ? 'Group' : (r.kind === 'team' || /team group/i.test(r.title || '') ? 'Team' : 'DM')}</span></span>
              ${unread > 0 && _activeChatRoom !== r.id ? `<span class="chat-unread-badge">${unread > 99 ? '99+' : unread}</span>` : ''}
              <span class="chat-room-btn-preview">${escapeHtml(previewText(r.last_message))}</span>
            `;
            btn.addEventListener('click', () => openChatRoom(r));
            list.appendChild(btn);
          });
        }
        const params = new URLSearchParams(window.location.search);
        const join = params.get('joinChat');
        if (join) {
          try {
            const room = await api('/bot/chats/join', { method: 'POST', body: { invite_code: join } });
            showToast('Joined discussion', 'success');
            await openChatRoom(room);
            params.delete('joinChat');
            const url = `${window.location.pathname}${params.toString() ? `?${params}` : ''}`;
            window.history.replaceState({}, '', url);
          } catch (err) {
            showToast(err.message, 'error');
          }
        }
      } catch (err) {
        showToast(err.message, 'error');
      }
    }

    async function openChatRoom(room) {
      _activeChatRoom = room.id;
      _activeChatTitle = room.title || 'Chat';
      const title = document.getElementById('chatRoomTitle');
      if (title) title.textContent = _activeChatTitle;
      const input = document.getElementById('chatMsgInput');
      const sendBtn = document.getElementById('chatSendBtn');
      const videoBtn = document.getElementById('chatVideoBtn');
      if (input) input.disabled = false;
      if (sendBtn) sendBtn.disabled = false;
      if (videoBtn) videoBtn.disabled = false;

      // Invite code for project groups (and any room that has one)
      const inviteRow = document.getElementById('chatInviteRow');
      const inviteShow = document.getElementById('chatInviteCodeShow');
      try {
        let full = room;
        if (!room.invite_code && room.kind === 'project') {
          full = await api(`/bot/chats/${room.id}/invite`, { method: 'POST', body: {} });
        } else if (room.kind === 'project' && !room.invite_code) {
          full = await api(`/bot/chats/${room.id}/invite`, { method: 'POST', body: { regenerate: true } });
        }
        if (inviteRow && inviteShow) {
          if (full.kind === 'project' || full.invite_code) {
            if (!full.invite_code) {
              full = await api(`/bot/chats/${room.id}/invite`, { method: 'POST', body: { regenerate: true } });
            }
            inviteRow.hidden = false;
            inviteShow.textContent = full.invite_code || '—';
            _activeChatInvite = full.invite_code || '';
          } else {
            inviteRow.hidden = true;
            _activeChatInvite = '';
          }
        }
      } catch (_) {
        if (inviteRow) inviteRow.hidden = true;
      }

      const msgs = await api(`/bot/chats/${room.id}/messages`);
      const log = document.getElementById('chatMsgLog');
      if (!log) return;
      log.innerHTML = '';
      (msgs || []).forEach((m) => log.appendChild(renderChatMessage(m)));
      log.scrollTop = log.scrollHeight;
      document.querySelectorAll('.chat-room-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.roomId === room.id);
        if (b.dataset.roomId === room.id) b.classList.remove('has-unread');
      });
      await api(`/bot/chats/${room.id}/read`, { method: 'POST' }).catch(() => { });
      const chatUnread = await api('/bot/chats/unread-total').catch(() => ({ total: 0 }));
      setNavBadge('team-chat', chatUnread?.total || 0);
      await loadTeamChatRoomsOnly();
    }

    let _activeChatInvite = '';
    let _calMonth = new Date();
    let _editingMomId = null;

    function fireSystemNotify(title, body) {
      try {
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          new Notification(title, { body, icon: '/favicon.ico' });
        }
      } catch (_) { }
      showToast(`${title}: ${body}`, 'success');
    }

    if (!window._teamChatBound) {
      window._teamChatBound = true;
      document.getElementById('chatStartDmBtn')?.addEventListener('click', async () => {
        const peerId = document.getElementById('chatPeerSelect')?.value;
        if (!peerId) return showToast('Select a colleague', 'error');
        try {
          const room = await api('/bot/chats/dm', { method: 'POST', body: { user_id: peerId } });
          fireSystemNotify('Chat started', 'Peer gets WhatsApp + can open Team chat. Further msgs = unread badge only.');
          await loadTeamChat();
          await openChatRoom(room);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
      document.getElementById('chatJoinBtn')?.addEventListener('click', async () => {
        const code = document.getElementById('chatJoinCode')?.value?.trim();
        if (!code) return;
        try {
          const room = await api('/bot/chats/join', { method: 'POST', body: { invite_code: code } });
          showToast('Joined', 'success');
          await loadTeamChat();
          await openChatRoom(room);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
      document.getElementById('chatSendForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!_activeChatRoom) return;
        const input = document.getElementById('chatMsgInput');
        const body = (input?.value || '').trim();
        if (!body) return;
        try {
          await api(`/bot/chats/${_activeChatRoom}/messages`, { method: 'POST', body: { body } });
          if (input) input.value = '';
          await openChatRoom({ id: _activeChatRoom, title: _activeChatTitle || document.getElementById('chatRoomTitle')?.textContent, kind: 'dm' });
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
      document.getElementById('chatVideoBtn')?.addEventListener('click', async () => {
        if (!_activeChatRoom) return showToast('Open a chat first', 'error');
        try {
          const res = await api(`/bot/chats/${_activeChatRoom}/meeting`, { method: 'POST', body: {} });
          const url = res.meeting_url;
          if (res.mom_warning) showToast(res.mom_warning, 'error');
          else fireSystemNotify('Meeting started', 'Jitsi opens in a new window. Keep this TaskFlow tab open so spoken words go into MoM. WhatsApp sent to members.');
          await openChatRoom({ id: _activeChatRoom, title: _activeChatTitle, kind: 'project' });
          if (url) await openInAppMeeting(url, res.mom?.id || null);
        } catch (err) {
          showToast(err.message || 'Could not start meeting', 'error');
        }
      });
      document.getElementById('chatCopyInviteBtn')?.addEventListener('click', async () => {
        const code = document.getElementById('chatInviteCodeShow')?.textContent || _activeChatInvite;
        if (!code) return;
        try {
          await navigator.clipboard.writeText(code);
          showToast('Invite code copied', 'success');
        } catch (_) {
          showToast(code, 'success');
        }
      });
      document.getElementById('chatNewInviteBtn')?.addEventListener('click', async () => {
        if (!_activeChatRoom) return;
        try {
          const room = await api(`/bot/chats/${_activeChatRoom}/invite`, {
            method: 'POST',
            body: { regenerate: true },
          });
          const show = document.getElementById('chatInviteCodeShow');
          if (show) show.textContent = room.invite_code;
          _activeChatInvite = room.invite_code;
          showToast('New invite code generated', 'success');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }

    // ─── Meetings / MoM ─────────────────────────────────────────────────────────
    async function loadMeetings() {
      const list = document.getElementById('momList');
      const editor = document.getElementById('momEditor');
      if (editor) editor.hidden = true;
      if (!list) return;
      try {
        const rows = await api('/bot/meetings');
        if (!rows.length) {
          list.innerHTML = '<div class="empty-state">No meetings yet. Start a video call from Team chat — MoM draft is created automatically.</div>';
          return;
        }
        const isAdmin = state.user.role === 'admin';
        if (isAdmin) {
          const byProj = {};
          rows.forEach((m) => {
            const key = m.project?.name || 'Other / DM meetings';
            if (!byProj[key]) byProj[key] = [];
            byProj[key].push(m);
          });
          list.innerHTML = Object.keys(byProj)
            .sort()
            .map((proj) => {
              const items = byProj[proj]
                .map(
                  (m) => `<button type="button" class="mom-card" data-mom-id="${m.id}">
                  <strong>${escapeHtml(m.title)}</strong>
                  <span class="mom-meta">${escapeHtml(m.starter?.full_name || '—')} · ${escapeHtml(formatChatTime(m.started_at))} · ${m.status}</span>
                  <pre class="mom-preview">${escapeHtml((m.mom_body || '').slice(0, 180))}</pre>
                </button>`
                )
                .join('');
              return `<div class="mom-project-block"><h3 class="mom-project-title">${escapeHtml(proj)}</h3>${items}</div>`;
            })
            .join('');
        } else {
          list.innerHTML = rows
            .map(
              (m) => `<button type="button" class="mom-card" data-mom-id="${m.id}">
              <strong>${escapeHtml(m.title)}</strong>
              <span class="mom-meta">${escapeHtml(m.project?.name || 'Chat')} · ${escapeHtml(formatChatTime(m.started_at))} · ${m.status}</span>
              <pre class="mom-preview">${escapeHtml((m.mom_body || '').slice(0, 180))}</pre>
            </button>`
            )
            .join('');
        }
        list.querySelectorAll('[data-mom-id]').forEach((btn) => {
          btn.addEventListener('click', () => openMomEditor(rows.find((r) => r.id === btn.dataset.momId)));
        });
      } catch (err) {
        list.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}<br/>Run <code>add_meeting_moms.sql</code> in Supabase.</div>`;
      }
    }

    async function openMomEditor(m) {
      if (!m) return;
      _editingMomId = m.id;
      const editor = document.getElementById('momEditor');
      if (editor) editor.hidden = false;
      const t = document.getElementById('momTitle');
      const b = document.getElementById('momBody');
      if (t) t.value = m.title || '';
      if (b) b.value = m.mom_body || '';
      editor?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (m.status !== 'final') {
        try {
          const row = await api(`/bot/meetings/${m.id}/from-chat`, { method: 'POST', body: {} });
          if (b && row?.mom_body) b.value = row.mom_body;
        } catch (_) {
          /* keep saved body */
        }
      }
    }

    if (!window._momBound) {
      window._momBound = true;
      document.getElementById('momSaveBtn')?.addEventListener('click', async () => {
        if (!_editingMomId) return;
        try {
          await api(`/bot/meetings/${_editingMomId}`, {
            method: 'PATCH',
            body: {
              title: document.getElementById('momTitle')?.value,
              mom_body: document.getElementById('momBody')?.value,
            },
          });
          showToast('MoM saved — also posted to Team chat', 'success');
          loadMeetings();
          if (_activeChatRoom) {
            try {
              await openChatRoom({ id: _activeChatRoom, title: _activeChatTitle || 'Chat', kind: 'project' });
            } catch (_) { }
          }
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
      document.getElementById('momFillChatBtn')?.addEventListener('click', async () => {
        if (!_editingMomId) return;
        try {
          const row = await api(`/bot/meetings/${_editingMomId}/from-chat`, { method: 'POST', body: {} });
          const b = document.getElementById('momBody');
          if (b) b.value = row.mom_body || '';
          showToast('Call captions loaded into MoM', 'success');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
      document.getElementById('momFinalBtn')?.addEventListener('click', async () => {
        if (!_editingMomId) return;
        try {
          await api(`/bot/meetings/${_editingMomId}`, {
            method: 'PATCH',
            body: {
              title: document.getElementById('momTitle')?.value,
              mom_body: document.getElementById('momBody')?.value,
              status: 'final',
            },
          });
          showToast('MoM marked final — posted to Team chat', 'success');
          loadMeetings();
          if (_activeChatRoom) {
            try {
              await openChatRoom({ id: _activeChatRoom, title: _activeChatTitle || 'Chat', kind: 'project' });
            } catch (_) { }
          }
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
      document.getElementById('momCloseBtn')?.addEventListener('click', () => {
        const editor = document.getElementById('momEditor');
        if (editor) editor.hidden = true;
        _editingMomId = null;
      });
    }

    // ─── Employee calendar ──────────────────────────────────────────────────────
    async function loadCalendar() {
      const grid = document.getElementById('calGrid');
      const label = document.getElementById('calMonthLabel');
      if (!grid) return;
      const y = _calMonth.getFullYear();
      const m = _calMonth.getMonth();
      if (label) {
        label.textContent = _calMonth.toLocaleString(undefined, { month: 'long', year: 'numeric' });
      }
      let tasks = [];
      try {
        tasks = (await api('/tasks/my')).filter((t) => !isRejectedTask(t));
      } catch (err) {
        grid.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
        return;
      }
      const today = new Date();
      const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
      const firstDow = new Date(y, m, 1).getDay();
      const daysInMonth = new Date(y, m + 1, 0).getDate();
      const heads = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
        .map((d) => `<div class="cal-head">${d}</div>`)
        .join('');
      let cells = '';
      for (let i = 0; i < firstDow; i++) cells += '<div class="cal-cell cal-empty"></div>';
      for (let day = 1; day <= daysInMonth; day++) {
        const key = `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const dayTasks = (tasks || []).filter((t) => String(t.target_date || '').slice(0, 10) === key);
        const chips = dayTasks
          .slice(0, 3)
          .map((t) => {
            const cls = calTaskClass(t, todayKey);
            return `<div class="cal-chip ${cls}" title="${escapeHtml(t.description || '')}">${escapeHtml((t.description || 'Task').slice(0, 22))}</div>`;
          })
          .join('');
        const more = dayTasks.length > 3 ? `<div class="cal-more">+${dayTasks.length - 3} more</div>` : '';
        cells += `<button type="button" class="cal-cell${key === todayKey ? ' cal-is-today' : ''}" data-day="${key}">
          <span class="cal-daynum">${day}</span>${chips}${more}
        </button>`;
      }
      grid.innerHTML = heads + cells;
      grid.querySelectorAll('[data-day]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const key = btn.dataset.day;
          const dayTasks = (tasks || []).filter((t) => String(t.target_date || '').slice(0, 10) === key);
          const detail = document.getElementById('calDayDetail');
          if (!detail) return;
          detail.innerHTML = dayTasks.length
            ? `<h3>${key}</h3>` +
            dayTasks
              .map((t) => {
                const cls = calTaskClass(t, todayKey);
                return `<div class="cal-detail-row ${cls}"><strong>${escapeHtml(t.description || 'Task')}</strong><span>${escapeHtml(t.status || '')} · ${escapeHtml(t.project?.name || '')}</span></div>`;
              })
              .join('')
            : `<h3>${key}</h3><p class="empty-state">No tasks</p>`;
        });
      });
    }

    function calTaskClass(t, todayKey) {
      const d = String(t.target_date || '').slice(0, 10);
      const done =
        t.status === 'Completed' ||
        t.verification_status === 'Verified' ||
        t.status === 'Verified';
      if (done) return 'cal-done';
      if (d && d < todayKey) return 'cal-overdue';
      if (d === todayKey) return 'cal-today';
      return 'cal-upcoming';
    }

    if (!window._calBound) {
      window._calBound = true;
      document.getElementById('calPrev')?.addEventListener('click', () => {
        _calMonth = new Date(_calMonth.getFullYear(), _calMonth.getMonth() - 1, 1);
        loadCalendar();
      });
      document.getElementById('calNext')?.addEventListener('click', () => {
        _calMonth = new Date(_calMonth.getFullYear(), _calMonth.getMonth() + 1, 1);
        loadCalendar();
      });
    }

    // ─── Project management ─────────────────────────────────────────────────────
    async function loadProjectMgmt() {
      try {
        const data = await api('/bot/management/projects');
        if (data.hint) showToast(data.hint, 'error');
        const projects = data.projects || [];
        const members = data.members || [];
        const fill = (sel, items, ph, labelKey = 'name') => {
          const el = document.getElementById(sel);
          if (!el) return;
          fillSelect(el, items, { placeholder: ph, labelKey });
        };
        fill('pmg-project', projects, 'Select project');
        fill('pmg-from', projects, 'From project');
        fill('pmg-to', projects, 'To project');
        const emps = state.master.employees?.length
          ? state.master.employees
          : await api('/master/employees').catch(() => []);
        fill('pmg-employee', emps, 'Select employee', 'full_name');
        fill('pmg-shift-emp', emps, 'Select employee', 'full_name');

        const box = document.getElementById('pmgMembers');
        if (box) {
          if (!members.length) {
            box.innerHTML = '<div class="empty-state">No project assignments yet</div>';
          } else {
            const byProj = {};
            members.forEach((m) => {
              const key = m.project_id;
              if (!byProj[key]) byProj[key] = [];
              byProj[key].push(m);
            });
            box.innerHTML = projects
              .map((p) => {
                const list = byProj[p.id] || [];
                if (!list.length) return '';
                return `<div class="ticket-card"><strong>${escapeHtml(p.name)}</strong><ul style="margin:8px 0 0;padding-left:18px">${list
                  .map((m) => `<li>${escapeHtml(m.user?.full_name || '—')}${m.role_on_project ? ` · ${escapeHtml(m.role_on_project)}` : ''}</li>`)
                  .join('')}</ul></div>`;
              })
              .join('');
          }
        }
      } catch (err) {
        showToast(err.message, 'error');
      }
    }

    if (!window._pmgBound) {
      window._pmgBound = true;
      document.getElementById('pmgAssignBtn')?.addEventListener('click', async () => {
        const project_id = document.getElementById('pmg-project')?.value;
        const user_id = document.getElementById('pmg-employee')?.value;
        if (!project_id || !user_id) return showToast('Pick project + employee', 'error');
        try {
          await api('/bot/management/assign', { method: 'POST', body: { project_id, user_id } });
          showToast('Assigned', 'success');
          loadProjectMgmt();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
      document.getElementById('pmgShiftBtn')?.addEventListener('click', async () => {
        const user_id = document.getElementById('pmg-shift-emp')?.value;
        const from_project_id = document.getElementById('pmg-from')?.value || null;
        const to_project_id = document.getElementById('pmg-to')?.value;
        if (!user_id || !to_project_id) return showToast('Pick employee + destination project', 'error');
        try {
          await api('/bot/management/shift', {
            method: 'POST',
            body: { user_id, from_project_id: from_project_id || undefined, to_project_id },
          });
          showToast('Shifted', 'success');
          loadProjectMgmt();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
      document.getElementById('pmgDiscussBtn')?.addEventListener('click', async () => {
        const project_id = document.getElementById('pmg-project')?.value;
        if (!project_id) return showToast('Pick a project first', 'error');
        try {
          const room = await api(`/bot/projects/${project_id}/discussion`, { method: 'POST' });
          const box = document.getElementById('pmgInviteBox');
          if (box) {
            box.hidden = false;
            box.textContent = `Discussion ready. Invite code: ${room.invite_code} · Share path: ${room.invite_path || ''}`;
          }
          showToast('Discussion opened — members notified on WhatsApp', 'success');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }

    __tfReadyFns.forEach((fn) => {
      try { fn(); } catch (e) { console.error(e); }
    });

    _enterApp = enterApp;
    _listenersBound = true;

    if (state.token && state.user) await enterApp();
  }

  /** Stop background polls when leaving /app (e.g. navigate to /hr). */
  export function unmountTaskflowApp() {
    document.getElementById('taskflowActionReminder')?.remove();
    if (_christmasSeasonHandler) {
      window.removeEventListener('tf-christmas-season-changed', _christmasSeasonHandler);
      _christmasSeasonHandler = null;
    }
    if (window._badgeInterval) {
      clearInterval(window._badgeInterval);
      window._badgeInterval = null;
    }
    if (window._leaveCancelInterval) {
      clearInterval(window._leaveCancelInterval);
      window._leaveCancelInterval = null;
    }
    if (_leaveHoldTransitionTimer) {
      clearTimeout(_leaveHoldTransitionTimer);
      _leaveHoldTransitionTimer = null;
    }
    if (window._timerInterval) {
      clearInterval(window._timerInterval);
      window._timerInterval = null;
    }
  }