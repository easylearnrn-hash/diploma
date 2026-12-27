// Admin Sidebar Navigation Component
// Include this script in all admin pages
// Updated: 2026-01-12 - Added Permission-Based Access Control

(function() {
  'use strict';

  // A page shown as a pop-up over another admin page has no menu of its own
  if (window.parent !== window && new URLSearchParams(location.search).get('window') === '1') return;

  // <script src="js/admin-sidebar.js" data-beside>: for pages with a design of their own (Admin Hub, certificates, public pages).
  // The menu lives in a shadow root, so its styles and ids and those of the page never meet, and the page is only moved aside.
  // data-beside="over": the open menu covers the page's own menu instead of pushing it. Only for a signed-in administrator, never in a frame.
  const beside = document.currentScript?.getAttribute('data-beside') ?? null;
  const isBeside = beside !== null;
  if (isBeside) {
    const isAdminHere = sessionStorage.getItem('isAdmin') === 'true' || (!sessionStorage.getItem('isLoggedIn') && localStorage.getItem('isAdmin') === 'true');
    if (window.parent !== window || !isAdminHere) return;
  }
  let root = document;   // where the menu is: the page, or its shadow root
  const byId = id => root.getElementById(id);

  // Get user permissions from localStorage/sessionStorage
  function getUserPermissions() {
    try {
      const permissionsStr = sessionStorage.getItem('userPermissions') || localStorage.getItem('userPermissions');
      return permissionsStr ? JSON.parse(permissionsStr) : null;
    } catch (e) {
      console.error('Error parsing permissions:', e);
      return null;
    }
  }

  // Check if user has a specific permission
  function hasPermission(permissionKey) {
    const permissions = getUserPermissions();
    
    // Debug logging
    console.log('🔍 Checking permission:', permissionKey);
    console.log('📋 User permissions:', permissions);
    
    if (!permissions) {
      // If no permissions found, check if user is main admin
      const userEmail = sessionStorage.getItem('userEmail') || localStorage.getItem('userEmail');
      const ADMIN_EMAILS = ['Hrachfilm@gmail.com', 'hrachfilm@gmail.com'];
      const isAdmin = ADMIN_EMAILS.some(email => email.toLowerCase() === userEmail?.toLowerCase());
      console.log('⚠️ No permissions object found, checking if main admin:', isAdmin);
      return isAdmin;
    }
    
    const hasAccess = permissions[permissionKey] === true;
    console.log(`${hasAccess ? '✅' : '❌'} Permission "${permissionKey}":`, hasAccess);
    return hasAccess;
  }

  // Check if user is main admin
  function isMainAdmin() {
    const userEmail = sessionStorage.getItem('userEmail') || localStorage.getItem('userEmail');
    const ADMIN_EMAILS = ['Hrachfilm@gmail.com', 'hrachfilm@gmail.com'];
    return ADMIN_EMAILS.some(email => email.toLowerCase() === userEmail?.toLowerCase());
  }

  // Menu icons: one hand-drawn line set on a 24px grid, coloured by the link (currentColor).
  // Size and stroke are attributes so the icons hold up even with an old cached stylesheet.
  const TINT = 'fill="currentColor" fill-opacity="0.14"';
  const NAV_ICONS = {
    dashboard: `<rect x="3.5" y="3.5" width="7" height="8.5" rx="1.8" ${TINT}/><rect x="13.5" y="3.5" width="7" height="5" rx="1.8"/><rect x="13.5" y="12" width="7" height="8.5" rx="1.8" ${TINT}/><rect x="3.5" y="15.5" width="7" height="5" rx="1.8"/>`,
    trend: `<path d="M3.5 3.5v14.8a2.2 2.2 0 0 0 2.2 2.2h14.8"/><path d="M7.5 15.2l3.6-4.5 3.2 2.7L20 6.5"/><path d="M15.8 6.5H20v4.2"/>`,
    clipboard: `<path d="M8.75 4.5H7.2A2.2 2.2 0 0 0 5 6.7v12.1A2.2 2.2 0 0 0 7.2 21h9.6a2.2 2.2 0 0 0 2.2-2.2V6.7a2.2 2.2 0 0 0-2.2-2.2h-1.55" ${TINT}/><rect x="8.75" y="2.75" width="6.5" height="3.5" rx="1.2"/><path d="M8.2 11.2l1.1 1.1 1.9-2.1M13.8 11.3h2.2M8.2 16.2l1.1 1.1 1.9-2.1M13.8 16.3h2.2"/>`,
    registry: `<circle cx="8.5" cy="8" r="3.3" ${TINT}/><path d="M2.8 19.5v-.7a5.7 5.7 0 0 1 11.4 0v.7"/><path d="M15.8 7h5.4M15.8 11.5h5.4M17.6 16h3.6"/>`,
    card: `<rect x="2.75" y="5" width="18.5" height="14" rx="2.4" ${TINT}/><path d="M2.75 9.75h18.5M6.5 15H10M15.5 15h2"/>`,
    graduation: `<path d="M12 4.5L2.5 9l9.5 4.5L21.5 9z" ${TINT}/><path d="M6.5 11v4.7c0 1.5 2.5 2.8 5.5 2.8s5.5-1.3 5.5-2.8V11M21.5 9v5.5"/>`,
    request: `<path d="M12.5 3.5H6.7a2.2 2.2 0 0 0-2.2 2.2v12.6a2.2 2.2 0 0 0 2.2 2.2h10.1a2.2 2.2 0 0 0 2.2-2.2V12.5"/><path d="M18.2 3.3a1.9 1.9 0 0 1 2.7 2.7l-7.5 7.5-3.6.9.9-3.6z" ${TINT}/><path d="M8.3 17.2h6.4"/>`,
    scales: `<path d="M12 3.5v17M8 20.5h8M5.5 7h13"/><path d="M2.5 14a3 3 0 0 0 6 0l-3-7z" ${TINT}/><path d="M15.5 14a3 3 0 0 0 6 0l-3-7z" ${TINT}/>`,
    institution: `<path d="M12 3L3.5 7.6v1.9h17V7.6z" ${TINT}/><path d="M6 9.5V17M10 9.5V17M14 9.5V17M18 9.5V17M4.8 17h14.4M3.5 20.5h17"/>`,
    grade: `<rect x="4" y="3.5" width="16" height="17" rx="2.4" ${TINT}/><path d="M7 16.2l3.1-8.4 3.1 8.4M8.1 13.4h4M15.9 7.6v3.6M14.1 9.4h3.6"/>`,
    calculator: `<rect x="5" y="3" width="14" height="18" rx="2.4" ${TINT}/><rect x="8" y="6" width="8" height="3.5" rx=".8"/><path stroke-width="2" d="M8.6 13.2h.01M12 13.2h.01M15.4 13.2h.01M8.6 17h.01M12 17h.01M15.4 17h.01"/>`,
    book: `<path d="M12 6.5c-1.8-1.5-4.4-2.2-7.7-2.2a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1c3.3 0 5.9.6 7.7 2.2 1.8-1.6 4.4-2.2 7.7-2.2a1 1 0 0 0 1-1v-12a1 1 0 0 0-1-1c-3.3 0-5.9.7-7.7 2.2z" ${TINT}/><path d="M12 6.5v14M6.3 8.7c1.2.1 2.1.3 3 .7M6.3 12.5c1.2.1 2.1.3 3 .7M17.7 8.7c-1.2.1-2.1.3-3 .7M17.7 12.5c-1.2.1-2.1.3-3 .7"/>`,
    document: `<path d="M13.5 3H7a2.2 2.2 0 0 0-2.2 2.2v13.6A2.2 2.2 0 0 0 7 21h10a2.2 2.2 0 0 0 2.2-2.2V8.7z" ${TINT}/><path d="M13.5 3v3.7a2 2 0 0 0 2 2h3.7M8.5 12.8h7M8.5 16.5H13"/>`,
    award: `<circle cx="12" cy="9" r="5.9" ${TINT}/><circle cx="12" cy="9" r="2.4"/><path d="M8.4 13.7L7 21.2l5-2.8 5 2.8-1.4-7.5"/>`,
    shield: `<path d="M12 3L4.8 5.7v5.6c0 4.5 3 8 7.2 9.7 4.2-1.7 7.2-5.2 7.2-9.7V5.7z" ${TINT}/><path d="M8.7 12l2.3 2.3 4.4-4.6"/>`,
    export: `<path d="M12 15.2V3.5M7.8 7.6L12 3.4l4.2 4.2"/><path d="M4 14v4.3a2.2 2.2 0 0 0 2.2 2.2h11.6a2.2 2.2 0 0 0 2.2-2.2V14"/>`,
    mail: `<rect x="2.75" y="5" width="18.5" height="14" rx="2.4" ${TINT}/><path d="M3.4 7.2l7.3 5.3a2.2 2.2 0 0 0 2.6 0l7.3-5.3"/>`,
    userSettings: `<circle cx="9.5" cy="7.6" r="3.7" ${TINT}/><path d="M3 19.8v-.6a6.5 6.5 0 0 1 8.4-6.2"/><circle cx="17" cy="17" r="2.3"/><path d="M17.00 14.70L17.00 13.00M18.63 15.37L19.83 14.17M19.30 17.00L21.00 17.00M18.63 18.63L19.83 19.83M17.00 19.30L17.00 21.00M15.37 18.63L14.17 19.83M14.70 17.00L13.00 17.00M15.37 15.37L14.17 14.17"/>`,
    gear: `<path d="M10.39 5.29L10.62 2.80L13.38 2.80L13.61 5.29L15.61 6.12L17.53 4.52L19.48 6.47L17.88 8.39L18.71 10.39L21.20 10.62L21.20 13.38L18.71 13.61L17.88 15.61L19.48 17.53L17.53 19.48L15.61 17.88L13.61 18.71L13.38 21.20L10.62 21.20L10.39 18.71L8.39 17.88L6.47 19.48L4.52 17.53L6.12 15.61L5.29 13.61L2.80 13.38L2.80 10.62L5.29 10.39L6.12 8.39L4.52 6.47L6.47 4.52L8.39 6.12z" ${TINT}/><circle cx="12" cy="12" r="2.9"/>`,
    logout: `<path d="M13.5 3.5H7a2.2 2.2 0 0 0-2.2 2.2v12.6A2.2 2.2 0 0 0 7 20.5h6.5"/><path d="M10.5 12h10M16.6 8l4 4-4 4"/>`
  };
  const navIcon = (name) => `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${NAV_ICONS[name]}</svg>`;
  window.acnhsNavIcon = navIcon;   // also used by admin-home.html

  // Create sidebar HTML
  function createAdminSidebar() {
    const page = window.location.pathname.split('/').pop();
    // Pages without a menu item of their own light up the item they belong to
    const currentPage = { 'alert.html': 'admin-hub.html', 'admin-video-library.html': 'admin-hub.html', 'admin-student-page.html': 'admin-students.html', 'VID.html': 'admin-students.html',
      'invoice.html': 'admin-payments.html', 'info.html': 'admin-applications.html', 'email.html': 'email-system.html' }[page] || page;
    const userEmail = sessionStorage.getItem('userEmail') || localStorage.getItem('userEmail') || 'Admin';
    const userName = sessionStorage.getItem('userName') || localStorage.getItem('userName') || userEmail;
    const userRole = sessionStorage.getItem('userRole') || localStorage.getItem('userRole') || 'Administrator';
    const initials = userName.split(' ').map(n => n.charAt(0)).join('').toUpperCase().slice(0, 2);

    // Menu items grouped by workflow (admissions → students → academics → records → system), each with its required permission
    const ADMIN_HUB_EMAILS = ['hrachfilm@gmail.com', 's.gharibyan@acnhs.am'];
    const menuSections = [
      { title: 'Overview', items: [
        { href: 'admin-home.html', icon: 'dashboard', text: 'Dashboard', permission: null },
        { href: 'admin-analytics.html', icon: 'trend', text: 'Analytics', permission: null, allowedEmails: ADMIN_HUB_EMAILS }
      ] },
      { title: 'Admissions', items: [
        { href: 'admin-applications.html', icon: 'clipboard', text: 'Applications', permission: 'view_applications' },
        { href: 'admin-payments.html', icon: 'card', text: 'Payments', permission: null, allowedEmails: ['hrachfilm@gmail.com'] }   // refused to everybody else by the server (js/owner-only.js)
      ] },
      { title: 'Students', items: [
        { href: 'admin-students.html', icon: 'graduation', text: 'Students', permission: 'view_applications' },
        { href: 'admin-forms.html', icon: 'request', text: 'Student Services', permission: 'view_applications' },
        { href: 'help-appeals.html', icon: 'scales', text: 'Appeals', permission: 'edit_applications' }
      ] },
      { title: 'Academics', items: [
        { href: 'admin-hub.html', icon: 'institution', text: 'Admin Hub', permission: null, allowedEmails: ADMIN_HUB_EMAILS },
        { href: 'admin-test-grades.html', icon: 'grade', text: 'Test Grades', permission: 'view_reports' },
        { href: 'help-grading.html', icon: 'calculator', text: 'Grading Calc', permission: 'view_reports' },
        { href: 'notes.html', icon: 'book', text: 'All Notes', permission: null, allowedEmails: ['hrachfilm@gmail.com'] }
      ] },
      { title: 'Records & Documents', items: [
        { href: 'documents.html', icon: 'document', text: 'Documents', permission: 'view_reports' },
        { href: 'certificate.html', icon: 'award', text: 'Certificates', permission: 'view_reports' },
        { href: 'verify-transcript.html', icon: 'shield', text: 'Verification', permission: 'view_applications' },
        { href: 'Export.html', icon: 'export', text: 'Export', permission: 'view_reports' }
      ] },
      { title: 'System', items: [
        { href: 'email-system.html', icon: 'mail', text: 'Email System', permission: 'send_emails' },
        { href: 'admin-users.html', icon: 'userSettings', text: 'User Management', permission: 'manage_users' },
        { href: '#', icon: 'gear', text: 'Settings', permission: null, id: 'settingsMenuItem' }
      ] }
    ];

    const currentEmail = (sessionStorage.getItem('userEmail') || localStorage.getItem('userEmail') || '').toLowerCase();
    const canSee = (item) => {
      if (item.allowedEmails) return item.allowedEmails.some(email => email.toLowerCase() === currentEmail);
      if (!item.permission) return true;
      return hasPermission(item.permission) || isMainAdmin();
    };
    const itemHTML = (item) => `
        <a href="${item.href}" class="nav-item ${currentPage === item.href ? 'active' : ''}" data-tooltip="${item.text}" ${item.id ? `id="${item.id}"` : ''}>
          <span class="icon">${navIcon(item.icon)}</span>
          <span class="text">${item.text}</span>
          ${item.href === 'admin-forms.html' ? '<span class="nav-badge" id="formsNavBadge" style="display:none">0</span>' : ''}
        </a>`;
    // A section heading appears only when the user can open at least one of its pages
    const navItemsHTML = menuSections.map(section => {
      const visible = section.items.filter(canSee);
      if (!visible.length) return '';
      return `<div class="nav-section" role="group" aria-label="${section.title}">
          <div class="nav-section-title">${section.title}</div>${visible.map(itemHTML).join('')}
        </div>`;
    }).join('');

    const logoSrc = window.ACNHS_LOGO_DATA_URL
      || window.ACNHS_LOGO_EMAIL_URL
      || (window.ACNHS_LOGO_BASE64 ? `data:image/png;base64,${window.ACNHS_LOGO_BASE64}` : 'assets/acnhs-seal.png');

    const sidebarHTML = `
      <!-- Mobile Menu Button -->
      <button class="mobile-menu-btn" id="mobileMenuBtn">☰</button>
      
      <!-- Sidebar Overlay (Mobile) -->
      <div class="sidebar-overlay" id="sidebarOverlay"></div>
      
      <!-- Admin Sidebar -->
      <aside class="admin-sidebar" id="adminSidebar">
        <button class="sidebar-toggle" id="sidebarToggle">◀</button>
        
        <div class="sidebar-logo" data-tooltip="Open menu">
          <img src="${logoSrc}" alt="ACNHS Logo" data-acnhs-logo>
          <h2>ACNHS Admin</h2>
        </div>
        
        <nav class="sidebar-nav">
          ${navItemsHTML}
        </nav>
        
        <div class="sidebar-footer">
          <div class="admin-info" data-tooltip="${userName}">
            <div class="admin-avatar">${initials}</div>
            <div class="admin-details">
              <div class="name">${userName}</div>
              <div class="role">${userRole}</div>
            </div>
          </div>
          <button class="logout-btn" id="adminLogoutBtn" data-tooltip="Logout">
            <span class="icon">${navIcon('logout')}</span>
            <span class="text">Logout</span>
          </button>
        </div>
      </aside>
      
      <!-- Logout Confirmation Modal -->
      <div class="modal" id="logoutModal" style="display: none; position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(2,8,20,0.78); z-index: 10000; align-items: center; justify-content: center; backdrop-filter: blur(8px);">
        <div style="
          width: 100%; max-width: 400px;
          border-radius: 20px;
          background: linear-gradient(180deg, #071b30 0%, #04111f 100%);
          border: 1px solid rgba(201,168,76,0.28);
          box-shadow: 0 32px 80px rgba(0,0,0,0.60), 0 0 0 1px rgba(201,168,76,0.06) inset;
          overflow: hidden;
        ">
          <!-- Gold accent bar -->
          <div style="height: 3px; background: linear-gradient(90deg, transparent 0%, #c9a84c 40%, #d4b56a 60%, transparent 100%);"></div>

          <!-- Header -->
          <div style="padding: 32px 32px 24px; text-align: center; position: relative;">
            <!-- Close button -->
            <button class="close-btn" id="closeLogoutModal" style="
              position: absolute; top: 16px; right: 16px;
              width: 28px; height: 28px; border-radius: 8px;
              background: rgba(201,168,76,0.08); border: 1px solid rgba(201,168,76,0.28);
              color: #8a8070; font-size: 16px; line-height: 1;
              cursor: pointer; display: flex; align-items: center; justify-content: center;
              transition: all 0.2s; padding: 0;
            ">×</button>

            <!-- Icon -->
            <div style="
              width: 64px; height: 64px; margin: 0 auto 18px;
              border-radius: 18px;
              background: linear-gradient(145deg, rgba(201,168,76,0.18) 0%, rgba(201,168,76,0.06) 100%);
              border: 1px solid rgba(201,168,76,0.28);
              box-shadow: 0 8px 24px rgba(201,168,76,0.12), 0 0 0 6px rgba(201,168,76,0.05);
              display: flex; align-items: center; justify-content: center;
              font-size: 28px;
            color: #e0c06a;
            ">${navIcon('logout').replace('width="21" height="21"', 'width="28" height="28"')}</div>

            <!-- Institution label -->
            <div style="
              font-size: 10px; font-weight: 800; letter-spacing: 0.12em;
              text-transform: uppercase; color: #c9a84c;
              margin-bottom: 8px;
            ">ARMENIAN COLLEGE OF NURSING &amp; HEALTH SCIENCES</div>

            <!-- Title -->
            <h2 style="font-size: 20px; font-weight: 900; letter-spacing: -0.03em; color: #f0ece3; margin: 0 0 10px;">Confirm Logout</h2>

            <!-- Subtitle -->
            <p style="font-size: 13px; color: #c8bfb2; line-height: 1.6; margin: 0;">You are about to end your session.<br>Any unsaved changes will be lost.</p>
          </div>

          <!-- Divider -->
          <div style="height: 1px; margin: 0 32px; background: linear-gradient(90deg, transparent, rgba(201,168,76,0.28), transparent);"></div>

          <!-- Buttons -->
          <div style="padding: 20px 32px 28px; display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
            <button id="cancelLogoutBtn" style="
              height: 44px; border-radius: 12px;
              background: rgba(201,168,76,0.06); color: #c8bfb2;
              border: 1px solid rgba(201,168,76,0.28);
              font-size: 13.5px; font-weight: 700;
              cursor: pointer; transition: all 0.2s ease;
            ">Cancel</button>
            <button id="confirmLogoutBtn" style="
              height: 44px; border-radius: 12px;
              background: linear-gradient(135deg, #ef4444 0%, #b91c1c 100%);
              color: #fff; border: none;
              font-size: 13.5px; font-weight: 700;
              cursor: pointer; transition: all 0.2s ease;
              box-shadow: 0 4px 16px rgba(239,68,68,0.28);
            ">Logout</button>
          </div>
        </div>
      </div>
      
      <!-- Settings Modal -->
      <div class="modal" id="settingsModal" style="display: none; position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0, 0, 0, 0.7); z-index: 10000; align-items: center; justify-content: center; backdrop-filter: blur(4px);">
        <div class="modal-content" style="max-width: 520px; max-height: calc(100vh - 32px); border-radius: 12px; overflow: hidden auto; background: #1e293b; box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);">
          <div class="modal-header" style="border: none; background: transparent; padding: 0; position: relative;">
            <button class="close-btn" id="closeSettingsModal" style="position: absolute; top: 12px; right: 12px; z-index: 10; background: rgba(15, 23, 42, 0.5); width: 28px; height: 28px; border-radius: 50%; display: flex; align-items: center; justify-content: center; color: #94a3b8; font-size: 20px; line-height: 1; padding: 0; backdrop-filter: blur(10px); border: none; cursor: pointer; transition: all 0.2s;">×</button>
            <div style="text-align: center; padding: 24px 28px 16px 28px; background: linear-gradient(135deg, rgba(99, 102, 241, 0.08), rgba(79, 70, 229, 0.05));">
              <div style="width: 56px; height: 56px; background: linear-gradient(135deg, #6366f1, #4f46e5); border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 30px; margin: 0 auto 12px auto; box-shadow: 0 6px 20px rgba(99, 102, 241, 0.3);">
                ⚙️
              </div>
              <h2 style="font-size: 18px; font-weight: 600; color: #f1f5f9; margin: 0; letter-spacing: -0.02em;">Settings</h2>
            </div>
          </div>
          <div style="padding: 24px 28px; background: #1e293b;">
            <!-- Email Notifications Section -->
            <div style="margin-bottom: 20px;">
              <h3 style="font-size: 14px; font-weight: 600; color: #f1f5f9; margin: 0 0 16px 0; display: flex; align-items: center; gap: 8px;">
                <span style="font-size: 18px;">📧</span> Email Notifications
              </h3>
              
              <!-- BCC Recipients List -->
              <div id="bccRecipientsList" style="display: flex; flex-direction: column; gap: 12px;">
                <!-- Recipients will be dynamically loaded here -->
              </div>
              
              <!-- Add New Recipient Button -->
              <button id="addBccRecipientBtn" style="width: 100%; margin-top: 12px; padding: 12px; background: rgba(99, 102, 241, 0.1); border: 1px dashed rgba(99, 102, 241, 0.3); border-radius: 8px; color: #818cf8; font-size: 13px; font-weight: 600; cursor: pointer; transition: all 0.2s; display: flex; align-items: center; justify-content: center; gap: 8px;">
                <span style="font-size: 16px;">➕</span> Add Email Recipient
              </button>
            </div>
            
            <div style="padding-top: 16px; border-top: 1px solid rgba(71, 85, 105, 0.3);">
              <div style="font-size: 12px; color: #64748b; display: flex; align-items: start; gap: 6px; line-height: 1.5;">
                <span style="font-size: 14px; margin-top: 1px;">💡</span>
                <div>
                  <div style="margin-bottom: 4px;">Each recipient can choose which email types to receive:</div>
                  <div style="padding-left: 12px; margin-top: 4px;">
                    <div>📝 <strong>Application Submissions</strong> - New student applications</div>
                    <div>📋 <strong>Status Changes</strong> - Application status updates</div>
                    <div>🔐 <strong>Password Resets</strong> - Student password reset notifications</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    return sidebarHTML;
  }

  // Puts the menu beside a page with its own design (data-beside)
  function initBeside() {
    if (document.getElementById('acnhsAdminMenu')) return;
    const style = document.createElement('style');
    const ownPadding = getComputedStyle(document.body).paddingLeft;
    style.textContent = `
      :root { --acnhs-menu: 70px; }
      :root.acnhs-menu-open { --acnhs-menu: 280px; }
      @media screen and (min-width: 769px) {
        body { padding-left: calc(var(--acnhs-menu) + ${ownPadding}) !important; transition: padding-left 0.3s ease; }
        header.site-header, #cookie-consent-banner { left: var(--acnhs-menu) !important; right: 0; width: auto !important; transition: left 0.3s ease; }
      }
      @media screen and (max-width: 768px) {
        header.site-header .nav { padding-left: 70px !important; }
        body:not(:has(header.site-header, .hub-hamburger)) { padding-top: 76px !important; }
        body:has(.hub-hamburger) .topbar { padding-left: 124px !important; }
      }
      @media screen and (max-width: 520px) { header.site-header .acn-logo-text { display: none !important; } }
      @media print { #acnhsAdminMenu { display: none !important; } }`;
    document.head.appendChild(style);

    const host = document.createElement('div');
    host.id = 'acnhsAdminMenu';
    host.style.visibility = 'hidden';
    root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        :host { all: initial; position: absolute; width: 0; height: 0; color: #f2f6fc; font: 400 15px/1.55 'Inter', system-ui, sans-serif; --text: #f2f6fc; --text-muted: #a9b8d2; --border: rgba(255,255,255,0.08); }
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
        button { font-family: inherit; }
      </style>
      <link rel="stylesheet" href="css/admin-sidebar.css">
      <style>
        @media (max-width: 768px) {
          .admin-sidebar { z-index: 5500; } .sidebar-overlay { z-index: 5400; }
          .mobile-menu-btn { top: 16px; left: 14px; width: 44px; height: 44px; z-index: 5300; }
          ${beside === 'over' ? '.mobile-menu-btn { top: 14px; left: 68px; z-index: 990; }' : ''}
        }
      </style>${createAdminSidebar()}`;
    const show = () => { host.style.visibility = ''; };
    root.querySelector('link').addEventListener('load', show);
    root.querySelector('link').addEventListener('error', show);
    document.body.appendChild(host);

    const sidebar = byId('adminSidebar');
    setupSidebarEvents();
    sidebar.classList.add('collapsed');
    if (beside !== 'over') new MutationObserver(() => document.documentElement.classList.toggle('acnhs-menu-open', !sidebar.classList.contains('collapsed'))).observe(sidebar, { attributeFilter: ['class'] });
    initFormsBadge();
  }

  // Initialize sidebar
  function initAdminSidebar() {
    if (isBeside) { initBeside(); return; }

    // Check if sidebar already exists
    if (byId('adminSidebar')) {
      return;
    }

    // Insert sidebar at the beginning of body
    const sidebarHTML = createAdminSidebar();
    document.body.insertAdjacentHTML('afterbegin', sidebarHTML);

    // Wrap existing content - find the main content container
    const sidebar = byId('adminSidebar');
    const overlay = byId('sidebarOverlay');
    const mobileBtn = byId('mobileMenuBtn');
    
    // Find existing content wrapper or create one
    let contentWrapper = null;
    
    // Check if there's already a wrapper with these classes
    const existingWrappers = document.querySelectorAll('.admin-content, .container, main, .main-content');
    
    if (existingWrappers.length > 0) {
      // Content is already wrapped, just ensure it's positioned correctly
      existingWrappers.forEach(wrapper => {
        // Move wrapper after sidebar elements if needed
        if (wrapper !== sidebar && wrapper !== overlay && wrapper !== mobileBtn) {
          document.body.appendChild(wrapper);
        }
      });
    } else {
      // No wrapper found, create one and wrap all non-sidebar content
      contentWrapper = document.createElement('div');
      contentWrapper.className = 'admin-content';
      
      // Move all non-sidebar elements into wrapper
      const elementsToWrap = [];
      for (let i = 0; i < document.body.children.length; i++) {
        const child = document.body.children[i];
        if (child !== sidebar && child !== overlay && child !== mobileBtn && child !== contentWrapper) {
          elementsToWrap.push(child);
        }
      }
      
      elementsToWrap.forEach(element => {
        contentWrapper.appendChild(element);
      });
      
      document.body.appendChild(contentWrapper);
    }

    // Setup event listeners
    setupSidebarEvents();

    // Always start collapsed on page load/refresh
    localStorage.setItem('sidebarCollapsed', 'true');
    sidebar.classList.add('collapsed');

    // Initialize submission badge
    initFormsBadge();
  }

  // While the menu is collapsed, shows the name of the icon under the pointer or with the keyboard focus
  function setupTooltip(sidebar) {
    const tip = document.createElement('div');
    tip.className = 'menu-tooltip';
    tip.setAttribute('aria-hidden', 'true');   // the links already carry their names
    sidebar.after(tip);
    const hide = () => tip.classList.remove('is-shown');
    const show = item => {
      if (!sidebar.classList.contains('collapsed')) return;
      const box = item.getBoundingClientRect();
      tip.textContent = item.dataset.tooltip;
      tip.style.left = `${sidebar.getBoundingClientRect().right + 10}px`;
      tip.style.top = `${box.top + box.height / 2}px`;
      tip.classList.add('is-shown');
    };
    sidebar.querySelectorAll('[data-tooltip]').forEach(item => {
      item.addEventListener('mouseenter', () => show(item));
      item.addEventListener('mouseleave', hide);
      item.addEventListener('focus', () => { if (item.matches(':focus-visible')) show(item); });
      item.addEventListener('blur', hide);
      item.addEventListener('click', hide);
    });
    // Scrolling moves another icon under the pointer
    sidebar.addEventListener('scroll', () => {
      const item = sidebar.querySelector('[data-tooltip]:hover');
      if (item) show(item); else hide();
    }, true);
  }

  // Setup event listeners
  function setupSidebarEvents() {
    const sidebar = byId('adminSidebar');
    setupTooltip(sidebar);
    const toggleBtn = byId('sidebarToggle');
    const logoElement = root.querySelector('.sidebar-logo');
    const logoutBtn = byId('adminLogoutBtn');
    const mobileMenuBtn = byId('mobileMenuBtn');
    const overlay = byId('sidebarOverlay');

    // Toggle sidebar collapse via LOGO click (desktop)
    if (logoElement) {
      logoElement.addEventListener('click', function() {
        sidebar.classList.toggle('collapsed');
        const isCollapsed = sidebar.classList.contains('collapsed');
        localStorage.setItem('sidebarCollapsed', isCollapsed);
      });
    }

    // Mobile menu toggle
    if (mobileMenuBtn) {
      mobileMenuBtn.addEventListener('click', function() {
        sidebar.classList.add('mobile-open');
        overlay.classList.add('show');
      });
    }

    // Close mobile menu
    if (overlay) {
      overlay.addEventListener('click', function() {
        sidebar.classList.remove('mobile-open');
        overlay.classList.remove('show');
      });
    }

    // Logout functionality
    if (logoutBtn) {
      logoutBtn.addEventListener('click', function() {
        const modal = byId('logoutModal');
        if (modal) modal.style.display = 'flex';
      });
    }
    
    // Logout modal event listeners
    const logoutModal = byId('logoutModal');
    const closeLogoutModal = byId('closeLogoutModal');
    const cancelLogoutBtn = byId('cancelLogoutBtn');
    const confirmLogoutBtn = byId('confirmLogoutBtn');
    
    // Close modal function
    function hideModal() {
      if (logoutModal) logoutModal.style.display = 'none';
    }
    
    // X button closes modal
    if (closeLogoutModal) {
      closeLogoutModal.addEventListener('click', hideModal);
      closeLogoutModal.addEventListener('mouseenter', function() {
        this.style.background = 'rgba(201,168,76,0.18)';
        this.style.color = '#e2cc92';
      });
      closeLogoutModal.addEventListener('mouseleave', function() {
        this.style.background = 'rgba(201,168,76,0.08)';
        this.style.color = '#8a8070';
      });
    }
    
    // Cancel button closes modal
    if (cancelLogoutBtn) {
      cancelLogoutBtn.addEventListener('click', hideModal);
      cancelLogoutBtn.addEventListener('mouseenter', function() {
        this.style.background = 'rgba(201,168,76,0.14)';
        this.style.color = '#e2cc92';
        this.style.transform = 'translateY(-1px)';
      });
      cancelLogoutBtn.addEventListener('mouseleave', function() {
        this.style.background = 'rgba(201,168,76,0.06)';
        this.style.color = '#c8bfb2';
        this.style.transform = 'translateY(0)';
      });
    }
    
    // Confirm button performs logout
    if (confirmLogoutBtn) {
      confirmLogoutBtn.addEventListener('click', function() {
        sessionStorage.clear();
        localStorage.removeItem('isLoggedIn');
        localStorage.removeItem('isAdmin');
        localStorage.removeItem('adminToken');
        localStorage.removeItem('userEmail');
        localStorage.removeItem('userId');
        window.location.href = 'login.html';
      });
      confirmLogoutBtn.addEventListener('mouseenter', function() {
        this.style.transform = 'translateY(-2px)';
        this.style.boxShadow = '0 8px 28px rgba(239,68,68,0.42)';
      });
      confirmLogoutBtn.addEventListener('mouseleave', function() {
        this.style.transform = 'translateY(0)';
        this.style.boxShadow = '0 4px 16px rgba(239,68,68,0.28)';
      });
    }
    
    // Close on backdrop click
    if (logoutModal) {
      logoutModal.addEventListener('click', function(e) {
        if (e.target === logoutModal) hideModal();
      });
    }

    // Close mobile menu when clicking nav items
    const navItems = sidebar.querySelectorAll('.nav-item');
    navItems.forEach(item => {
      item.addEventListener('click', function() {
        if (window.innerWidth <= 768) {
          sidebar.classList.remove('mobile-open');
          overlay.classList.remove('show');
        }
      });
    });
    
    // Settings modal functionality
    const settingsMenuItem = byId('settingsMenuItem');
    const settingsModal = byId('settingsModal');
    const closeSettingsModal = byId('closeSettingsModal');
    const bccRecipientsList = byId('bccRecipientsList');
    const addBccRecipientBtn = byId('addBccRecipientBtn');
    
    // Default BCC recipients
    const defaultRecipients = [
      { 
        email: 'hrachfilm@gmail.com', 
        enabled: true, 
        label: 'Main Admin',
        emailTypes: {
          applicationSubmission: true,
          statusChange: true,
          passwordReset: true
        }
      }
    ];
    
    // Get BCC recipients from localStorage
    function getBccRecipients() {
      try {
        const stored = localStorage.getItem('bccRecipients');
        return stored ? JSON.parse(stored) : defaultRecipients;
      } catch (e) {
        console.error('Error loading BCC recipients:', e);
        return defaultRecipients;
      }
    }
    
    // Save BCC recipients to localStorage
    function saveBccRecipients(recipients) {
      localStorage.setItem('bccRecipients', JSON.stringify(recipients));
      console.log('💾 BCC Recipients saved:', recipients);
    }
    
    // Create recipient card HTML
    function createRecipientCard(recipient, index) {
      // Ensure emailTypes exists with defaults
      const emailTypes = recipient.emailTypes || {
        applicationSubmission: true,
        statusChange: true,
        passwordReset: true
      };
      
      return `
        <div class="bcc-recipient-card" data-index="${index}" style="background: rgba(51, 65, 85, 0.5); padding: 14px; border-radius: 8px; border: 1px solid rgba(71, 85, 105, 0.3);">
          <div style="display: flex; gap: 12px; align-items: flex-start; margin-bottom: 12px;">
            <label style="position: relative; display: inline-block; width: 48px; height: 26px; flex-shrink: 0; margin-top: 20px;">
              <input type="checkbox" class="recipient-toggle" data-index="${index}" ${recipient.enabled ? 'checked' : ''} style="opacity: 0; width: 0; height: 0;">
              <span style="position: absolute; cursor: pointer; top: 0; left: 0; right: 0; bottom: 0; background-color: ${recipient.enabled ? '#10b981' : '#475569'}; transition: 0.3s; border-radius: 26px; box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.2);"></span>
              <span style="position: absolute; content: ''; height: 20px; width: 20px; left: ${recipient.enabled ? '25px' : '3px'}; bottom: 3px; background-color: white; transition: 0.3s; border-radius: 50%; box-shadow: 0 2px 4px rgba(0, 0, 0, 0.3);"></span>
            </label>
            <div style="flex: 1;">
              <input type="text" class="recipient-label" data-index="${index}" value="${recipient.label || ''}" placeholder="Label (e.g., Admin, HR)" style="width: 100%; padding: 6px 10px; background: rgba(15, 23, 42, 0.5); border: 1px solid rgba(71, 85, 105, 0.3); border-radius: 6px; color: #e2e8f0; font-size: 12px; font-weight: 600; margin-bottom: 6px;">
              <input type="email" class="recipient-email" data-index="${index}" value="${recipient.email}" placeholder="email@example.com" style="width: 100%; padding: 6px 10px; background: rgba(15, 23, 42, 0.5); border: 1px solid rgba(71, 85, 105, 0.3); border-radius: 6px; color: #94a3b8; font-size: 12px; font-family: monospace; margin-bottom: 10px;">
              
              <!-- Email Type Checkboxes -->
              <div style="display: flex; flex-direction: column; gap: 6px; padding: 10px; background: rgba(15, 23, 42, 0.3); border-radius: 6px; border: 1px solid rgba(71, 85, 105, 0.2);">
                <div style="font-size: 11px; font-weight: 700; color: #94a3b8; margin-bottom: 4px; text-transform: uppercase; letter-spacing: 0.5px;">Receive Copies Of:</div>
                
                <label style="display: flex; align-items: center; gap: 8px; cursor: pointer; padding: 4px; border-radius: 4px; transition: background 0.2s;" onmouseover="this.style.background='rgba(71,85,105,0.2)'" onmouseout="this.style.background='transparent'">
                  <input type="checkbox" class="email-type-checkbox" data-index="${index}" data-type="applicationSubmission" ${emailTypes.applicationSubmission ? 'checked' : ''} style="width: 16px; height: 16px; cursor: pointer; accent-color: #10b981;">
                  <span style="font-size: 12px; color: #cbd5e1; flex: 1;">📝 Application Submissions</span>
                </label>
                
                <label style="display: flex; align-items: center; gap: 8px; cursor: pointer; padding: 4px; border-radius: 4px; transition: background 0.2s;" onmouseover="this.style.background='rgba(71,85,105,0.2)'" onmouseout="this.style.background='transparent'">
                  <input type="checkbox" class="email-type-checkbox" data-index="${index}" data-type="statusChange" ${emailTypes.statusChange ? 'checked' : ''} style="width: 16px; height: 16px; cursor: pointer; accent-color: #10b981;">
                  <span style="font-size: 12px; color: #cbd5e1; flex: 1;">📋 Status Changes</span>
                </label>
                
                <label style="display: flex; align-items: center; gap: 8px; cursor: pointer; padding: 4px; border-radius: 4px; transition: background 0.2s;" onmouseover="this.style.background='rgba(71,85,105,0.2)'" onmouseout="this.style.background='transparent'">
                  <input type="checkbox" class="email-type-checkbox" data-index="${index}" data-type="passwordReset" ${emailTypes.passwordReset ? 'checked' : ''} style="width: 16px; height: 16px; cursor: pointer; accent-color: #10b981;">
                  <span style="font-size: 12px; color: #cbd5e1; flex: 1;">🔐 Password Resets</span>
                </label>
              </div>
            </div>
            <button class="delete-recipient-btn" data-index="${index}" style="width: 32px; height: 32px; background: rgba(239, 68, 68, 0.1); border: 1px solid rgba(239, 68, 68, 0.3); border-radius: 6px; color: #f87171; font-size: 16px; cursor: pointer; transition: all 0.2s; display: flex; align-items: center; justify-content: center; padding: 0; flex-shrink: 0;">🗑️</button>
          </div>
        </div>
      `;
    }
    
    // Render all recipients
    function renderBccRecipients() {
      const recipients = getBccRecipients();
      if (bccRecipientsList) {
        bccRecipientsList.innerHTML = recipients.map((r, i) => createRecipientCard(r, i)).join('');
        attachRecipientEventListeners();
      }
    }
    
    // Attach event listeners to recipient cards
    function attachRecipientEventListeners() {
      const recipients = getBccRecipients();
      
      // Toggle switches
      root.querySelectorAll('.recipient-toggle').forEach(toggle => {
        toggle.addEventListener('change', function() {
          const index = parseInt(this.dataset.index);
          recipients[index].enabled = this.checked;
          saveBccRecipients(recipients);
          showNotification(this.checked ? '✅ Recipient enabled' : '🔕 Recipient disabled');
          renderBccRecipients(); // Re-render to update toggle color
        });
      });
      
      // Email type checkboxes
      root.querySelectorAll('.email-type-checkbox').forEach(checkbox => {
        checkbox.addEventListener('change', function() {
          const index = parseInt(this.dataset.index);
          const type = this.dataset.type;
          
          // Ensure emailTypes object exists
          if (!recipients[index].emailTypes) {
            recipients[index].emailTypes = {
              applicationSubmission: true,
              statusChange: true,
              passwordReset: true
            };
          }
          
          recipients[index].emailTypes[type] = this.checked;
          saveBccRecipients(recipients);
          
          const typeNames = {
            applicationSubmission: 'Application Submissions',
            statusChange: 'Status Changes',
            passwordReset: 'Password Resets'
          };
          
          showNotification(
            this.checked 
              ? `✅ ${typeNames[type]} enabled` 
              : `🔕 ${typeNames[type]} disabled`
          );
        });
      });
      
      // Email inputs
      root.querySelectorAll('.recipient-email').forEach(input => {
        input.addEventListener('blur', function() {
          const index = parseInt(this.dataset.index);
          const email = this.value.trim();
          if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            recipients[index].email = email;
            saveBccRecipients(recipients);
            showNotification('💾 Email updated');
          } else if (email) {
            showNotification('❌ Invalid email format', true);
            this.value = recipients[index].email; // Revert to saved value
          }
        });
      });
      
      // Label inputs
      root.querySelectorAll('.recipient-label').forEach(input => {
        input.addEventListener('blur', function() {
          const index = parseInt(this.dataset.index);
          recipients[index].label = this.value.trim();
          saveBccRecipients(recipients);
        });
      });
      
      // Delete buttons
      root.querySelectorAll('.delete-recipient-btn').forEach(btn => {
        btn.addEventListener('click', function() {
          const index = parseInt(this.dataset.index);
          if (confirm(`Remove ${recipients[index].email} from BCC recipients?`)) {
            recipients.splice(index, 1);
            saveBccRecipients(recipients);
            renderBccRecipients();
            showNotification('🗑️ Recipient removed');
          }
        });
        
        btn.addEventListener('mouseenter', function() {
          this.style.background = 'rgba(239, 68, 68, 0.2)';
          this.style.transform = 'scale(1.05)';
        });
        
        btn.addEventListener('mouseleave', function() {
          this.style.background = 'rgba(239, 68, 68, 0.1)';
          this.style.transform = 'scale(1)';
        });
      });
    }
    
    // Add new recipient
    if (addBccRecipientBtn) {
      addBccRecipientBtn.addEventListener('click', function() {
        const recipients = getBccRecipients();
        recipients.push({
          email: '',
          enabled: true,
          label: 'New Recipient',
          emailTypes: {
            applicationSubmission: true,
            statusChange: true,
            passwordReset: true
          }
        });
        saveBccRecipients(recipients);
        renderBccRecipients();
        showNotification('➕ New recipient added');
        
        // Focus on the new email input
        setTimeout(() => {
          const emailInputs = root.querySelectorAll('.recipient-email');
          if (emailInputs.length > 0) {
            emailInputs[emailInputs.length - 1].focus();
          }
        }, 100);
      });
      
      addBccRecipientBtn.addEventListener('mouseenter', function() {
        this.style.background = 'rgba(99, 102, 241, 0.15)';
        this.style.borderColor = 'rgba(99, 102, 241, 0.5)';
        this.style.transform = 'translateY(-1px)';
      });
      
      addBccRecipientBtn.addEventListener('mouseleave', function() {
        this.style.background = 'rgba(99, 102, 241, 0.1)';
        this.style.borderColor = 'rgba(99, 102, 241, 0.3)';
        this.style.transform = 'translateY(0)';
      });
    }
    
    // Show notification helper
    function showNotification(message, isError = false) {
      const notification = document.createElement('div');
      notification.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        background: ${isError ? 'linear-gradient(135deg, #ef4444, #dc2626)' : 'linear-gradient(135deg, #10b981, #059669)'};
        color: white;
        padding: 12px 20px;
        border-radius: 8px;
        font-size: 14px;
        font-weight: 600;
        box-shadow: 0 4px 12px ${isError ? 'rgba(239, 68, 68, 0.3)' : 'rgba(16, 185, 129, 0.3)'};
        z-index: 10001;
        animation: slideInRight 0.3s ease;
      `;
      notification.textContent = message;
      document.body.appendChild(notification);
      
      setTimeout(() => {
        notification.style.animation = 'slideOutRight 0.3s ease';
        setTimeout(() => notification.remove(), 300);
      }, 2500);
    }
    
    // Open settings modal
    if (settingsMenuItem) {
      settingsMenuItem.addEventListener('click', function(e) {
        e.preventDefault();
        if (settingsModal) {
          settingsModal.style.display = 'flex';
          renderBccRecipients(); // Load and render recipients
        }
        // Close mobile menu if open
        if (window.innerWidth <= 768) {
          sidebar.classList.remove('mobile-open');
          overlay.classList.remove('show');
        }
      });
    }
    
    // Close settings modal
    function hideSettingsModal() {
      if (settingsModal) settingsModal.style.display = 'none';
    }
    
    if (closeSettingsModal) {
      closeSettingsModal.addEventListener('click', hideSettingsModal);
      closeSettingsModal.addEventListener('mouseenter', function() {
        this.style.transform = 'rotate(90deg)';
        this.style.background = 'rgba(71, 85, 105, 0.5)';
      });
      closeSettingsModal.addEventListener('mouseleave', function() {
        this.style.transform = 'rotate(0deg)';
        this.style.background = 'rgba(15, 23, 42, 0.5)';
      });
    }
    
    // Close on backdrop click
    if (settingsModal) {
      settingsModal.addEventListener('click', function(e) {
        if (e.target === settingsModal) hideSettingsModal();
      });
    }
    
    // Add CSS animation styles if not present
    if (!document.getElementById('sidebarAnimationStyles')) {
      const style = document.createElement('style');
      style.id = 'sidebarAnimationStyles';
      style.textContent = `
        @keyframes slideInRight {
          from { transform: translateX(400px); opacity: 0; }
          to { transform: translateX(0); opacity: 1; }
        }
        @keyframes slideOutRight {
          from { transform: translateX(0); opacity: 1; }
          to { transform: translateX(400px); opacity: 0; }
        }
        .nav-badge {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-width: 18px;
          height: 18px;
          padding: 0 5px;
          border-radius: 9px;
          background: #ef4444;
          color: #fff;
          font-size: 11px;
          font-weight: 700;
          line-height: 1;
          margin-left: auto;
          flex-shrink: 0;
          box-shadow: 0 2px 6px rgba(239,68,68,0.45);
        }
      `;
      document.head.appendChild(style);
    }
  }

  /* ============================================================
     FORMS BADGE — unread submission count
     ============================================================ */
  function initFormsBadge() {
    const currentPage = window.location.pathname.split('/').pop();

    if (currentPage === 'admin-forms.html') {
      // Mark seen and hide badge
      localStorage.setItem('formsLastSeen', new Date().toISOString());
      const badge = byId('formsNavBadge');
      if (badge) badge.style.display = 'none';
      return;
    }

    // Fetch count on other pages, then poll every 60 s
    fetchFormsBadgeCount();
    setInterval(fetchFormsBadgeCount, 60000);
  }

  async function fetchFormsBadgeCount() {
    try {
      if (typeof initSupabase !== 'function') return;
      const sbClient = initSupabase();
      if (!sbClient) return;

      const lastSeen = localStorage.getItem('formsLastSeen');
      let query = sbClient
        .from('student_form_submissions')
        .select('id', { count: 'exact', head: true });

      if (lastSeen) {
        query = query.gt('submitted_at', lastSeen);
      }

      const { count, error } = await query;
      if (error) return;

      const badge = byId('formsNavBadge');
      if (!badge) return;

      if (count && count > 0) {
        badge.textContent = count > 99 ? '99+' : String(count);
        badge.style.display = 'inline-flex';
      } else {
        badge.style.display = 'none';
      }
    } catch(e) {
      console.warn('Forms badge fetch failed:', e);
    }
  }

  // Initialize when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAdminSidebar);
  } else {
    initAdminSidebar();
  }

  // Export for manual initialization if needed
  window.initAdminSidebar = initAdminSidebar;
})();
