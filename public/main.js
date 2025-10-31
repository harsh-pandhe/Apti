// --- GLOBAL STATE ---
const app = {
    currentUser: null, // { id, username, role, displayName }
    currentView: 'login',
    currentTest: null, // { userTest, test }
    testIntervalTimer: null,
    testOverallTimer: null,
    audioContext: null,
    buzzer: null
};

// --- API HELPERS ---
async function api(endpoint, method = 'GET', body = null) {
    const options = {
        method,
        headers: { 'Content-Type': 'application/json' },
    };
    if (body) options.body = JSON.stringify(body);

    try {
        const response = await fetch(`/api${endpoint}`, options);
        if (!response.ok) {
            const errorText = await response.text();
            let error;
            try {
                error = JSON.parse(errorText);
            } catch (e) {
                error = { message: errorText || 'Server error' }
            }
            throw new Error(error.message);
        }
        if (response.status === 204) return null; // No content
        return response.json();
    } catch (e) {
        console.error('API Error:', e.message);
        showToast(e.message, 'error');
        throw e; // Re-throw to stop execution
    }
}

// --- AUDIO ---
function initAudio() {
    if (!app.audioContext) {
        try {
            app.audioContext = new (window.AudioContext || window.webkitAudioContext)();
            console.log('AudioContext started.');
        } catch (e) {
            console.error('Web Audio API is not supported in this browser');
        }
    }
}

function playBuzzer() {
    if (!app.audioContext) return;
    try {
        const oscillator = app.audioContext.createOscillator();
        const gain = app.audioContext.createGain();

        oscillator.type = 'sawtooth'; // Harsh sound
        oscillator.frequency.setValueAtTime(800, app.audioContext.currentTime);
        oscillator.frequency.exponentialRampToValueAtTime(400, app.audioContext.currentTime + 0.15);

        gain.gain.setValueAtTime(0.3, app.audioContext.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.0001, app.audioContext.currentTime + 0.15);

        oscillator.connect(gain);
        gain.connect(app.audioContext.destination);

        oscillator.start(app.audioContext.currentTime);
        oscillator.stop(app.audioContext.currentTime + 0.15);
    } catch (e) {
        console.error('Error playing buzzer:', e);
    }
}

// --- VIEW RENDERING ---
function renderView(viewName, data = null) {
    app.currentView = viewName;
    const container = document.getElementById('app-container');

    // Clear any active test timers
    if (app.testIntervalTimer) clearInterval(app.testIntervalTimer);
    if (app.testOverallTimer) clearTimeout(app.testOverallTimer);

    let html = '';
    switch (viewName) {
        case 'login':
            html = renderLoginView();
            break;
        case 'adminDashboard':
            html = renderAdminDashboard();
            break;
        case 'adminUserManagement':
            html = renderAdminUserManagement();
            break;
        case 'adminTestCreation':
            html = renderAdminTestCreation(data);
            break;
        case 'adminTestAssignment':
            html = renderAdminTestAssignment();
            break;
        case 'adminResults':
            html = renderAdminResults();
            break;
        case 'userDashboard':
            html = renderUserDashboard();
            break;
        case 'userTestTaking':
            html = renderUserTestTaking(data);
            break;
        case 'leaderboard':
            html = renderLeaderboard(data);
            break;
        default:
            html = renderLoginView();
    }
    container.innerHTML = html;

    // --- Call load/async functions AFTER innerHTML is set ---
    setTimeout(() => {
        switch (viewName) {
            case 'adminUserManagement':
                loadUsersForAdmin();
                break;
            case 'adminTestCreation':
                loadTestsForAdmin();
                break;
            case 'adminTestAssignment':
                loadTestsAndUsersForAssignment();
                break;
            case 'adminResults':
                loadTestsForResults();
                break;
            case 'userDashboard':
                loadUserTests();
                break;
            case 'userTestTaking':
                startTest(data);
                break;
            case 'leaderboard':
                loadLeaderboardData(data);
                break;
            // No default needed for login
        }
    }, 0);
}

function getNav(role) {
    const navItems = role === 'admin' ? [
        { view: 'adminDashboard', text: 'Dashboard' },
        { view: 'adminUserManagement', text: 'User Management' },
        { view: 'adminTestCreation', text: 'Test Creator' },
        { view: 'adminTestAssignment', text: 'Test Assignment' },
        { view: 'adminResults', text: 'Results & Leaderboard' },
    ] : [
        { view: 'userDashboard', text: 'My Dashboard' },
    ];

    return `
        <div class="sidebar">
            <h1 class="sidebar-title">Test App</h1>
            <nav>
                ${navItems.map(item => `
                    <button data-action="navigate" data-view="${item.view}" class="nav-btn ${app.currentView === item.view ? 'active' : ''}">
                        ${item.text}
                    </button>
                `).join('')}
            </nav>
            <button data-action="logout" class="nav-btn logout-btn" style="margin-top: 2rem;">Logout</button>
        </div>
    `;
}

function getDashboardWrapper(title, content) {
    return `
        <div class="dashboard-layout">
            ${getNav(app.currentUser.role)}
            <div class="main-content">
                <div class="top-bar">
                    <h2 class="h2">${title}</h2>
                    <span>Welcome, <strong>${app.currentUser.displayName}</strong></span>
                </div>
                <div id="view-content">
                    ${content}
                </div>
            </div>
        </div>
    `;
}

function getLoadingSpinner() {
    return '<div class="spinner"></div>';
}

function showModal(title, content, showClose = true) {
    const modalId = 'global-modal';
    let modal = document.getElementById(modalId);
    if (modal) modal.remove();

    modal = document.createElement('div');
    modal.id = modalId;
    modal.innerHTML = `
        <div class="modal-content">
            ${showClose ? '<button data-action="close-modal" class="modal-close">&times;</button>' : ''}
            <h3 class="h3">${title}</h3>
            <div>${content}</div>
        </div>
    `;
    document.body.appendChild(modal);
}

function showToast(message, type = 'success') {
    const toastId = 'global-toast';
    let toast = document.getElementById(toastId);
    if (toast) toast.remove();

    toast = document.createElement('div');
    toast.id = toastId;
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    document.body.appendChild(toast);

    setTimeout(() => toast.remove(), 3000);
}

// --- GLOBAL CLICK HANDLER ---
async function handleGlobalClick(e) {
    initAudio(); // Start audio on first click

    // Check for wheel spin click
    const spinButton = e.target.closest('#spin');
    if (spinButton) {
        handleWheelSpin();
        return;
    }

    const target = e.target.closest('button');
    if (!target) return;

    const action = target.dataset.action;
    const id = target.dataset.id;
    const view = target.dataset.view;
    const testid = target.dataset.testid;

    switch (action) {
        // Auth & Nav
        case 'navigate': renderView(view); break;
        case 'login': handleLogin(); break;
        case 'toggle-password':
            const passwordInput = document.getElementById('password');
            const toggleButton = target.querySelector('span');
            if (passwordInput.type === 'password') {
                passwordInput.type = 'text';
                toggleButton.textContent = '🙈';
            } else {
                passwordInput.type = 'password';
                toggleButton.textContent = '👁️';
            }
            break;
        case 'logout':
            app.currentUser = null;
            sessionStorage.removeItem('eventAppUser');
            // *** FIX: Clear test ID on logout ***
            sessionStorage.removeItem('currentTestId');
            renderView('login');
            break;

        // Modals
        case 'close-modal': document.getElementById('global-modal')?.remove(); break;
        case 'close-wheel':
            document.getElementById('global-modal')?.remove();
            startTest(app.currentTest); // Resume timers
            break;

        // Admin: User
        case 'create-user': handleCreateUser(); break;
        case 'delete-user': handleDeleteUser(id); break;

        // Admin: Test
        case 'add-question': addQuestionField(); break;
        case 'save-test': handleSaveTest(id); break;
        case 'edit-test':
            const test = await api(`/tests`);
            const testToEdit = test.find(t => t.id == id);
            renderView('adminTestCreation', testToEdit);
            break;
        case 'delete-test': handleDeleteTest(id); break;

        // Admin: Assign
        case 'assign-test': handleAssignTest(); break;

        // Admin: Results
        case 'view-results': loadTestResults(id); break;
        case 'launch-leaderboard': handleLaunchLeaderboard(id); break;

        // User: Test
        case 'start-test': handleStartOrResumeTest(id); break;
        case 'submit-test': handleSubmitTest(false, id); break;
        case 'view-leaderboard': renderView('leaderboard', id); break;
    }
}

// --- LOGIN LOGIC ---
function renderLoginView() {
    return `
      <div class="login-container-wrapper">
        <div class="login-container">
            <div class="login-form-wrapper">
                <h1 class="login-title">Sign in to your Account</h1>
                <p class="login-subtitle">Welcome! Please enter your details.</p>
                <div class="form-group">
                    <label for="username" class="form-label">Username</label>
                    <input type="text" id="username" class="form-input" value="admin" placeholder="Enter your username">
                </div>
                <div class="form-group">
                    <label for="password" class="form-label">Password</label>
                    <div class="password-input-group">
                        <input type="password" id="password" class="form-input" value="admin" placeholder="Enter your password">
                        <button type="button" class="toggle-password-visibility" data-action="toggle-password">
                            <span class="icon">👁️</span>
                        </button>
                    </div>
                </div>
                <button data-action="login" class="btn btn-primary btn-full" style="margin-top: 1rem;">SIGN IN</button>
            </div>
            <div class="login-illustration-wrapper">
                <!-- Illustration is now a background image -->
            </div>
        </div>
      </div>
    `;
}

async function handleLogin() {
    const username = document.getElementById('username').value;
    const password = document.getElementById('password').value;

    try {
        const { user } = await api('/login', 'POST', { username, password });
        app.currentUser = user; // This user object now has .id
        sessionStorage.setItem('eventAppUser', JSON.stringify(user)); // Save session
        showToast('Login successful!', 'success');
        renderView(user.role === 'admin' ? 'adminDashboard' : 'userDashboard');
    } catch (e) {
        // Error toast is already shown by api()
    }
}


// --- SHARED: LEADERBOARD ---
function renderLeaderboard(testId) {
    const content = `
        <div class="card">
            <h3 class="h3" id="leaderboard-title">Leaderboard</h3>
            <div id="leaderboard-container">${getLoadingSpinner()}</div>
            <button data-action="navigate" data-view="${app.currentUser.role === 'admin' ? 'adminResults' : 'userDashboard'}" class="btn btn-secondary" style="margin-top: 1rem;">
                &larr; Back
            </button>
        </div>
    `;
    // Admin and User see the same leaderboard content, but wrapper is different
    if (app.currentUser.role === 'admin') {
        document.getElementById('view-content').innerHTML = content;
    } else {
        return getDashboardWrapper('Leaderboard', content);
    }
}

async function loadLeaderboardData(testId) {
    const container = document.getElementById('leaderboard-container');
    if (!container) return; // Guard clause
    container.innerHTML = getLoadingSpinner();
    try {
        const results = await api(`/leaderboard/${testId}`);
        if (results.length === 0) {
            container.innerHTML = '<p>No completed results for this test yet.</p>';
            return;
        }

        // Find test title
        try {
            const tests = await api('/tests');
            const test = tests.find(t => t.id == testId);
            const titleEl = document.getElementById('leaderboard-title');
            if (test && titleEl) titleEl.textContent = `Leaderboard: ${test.title}`;
        } catch (e) { }

        container.innerHTML = `
            <table style="width: 100%; border-collapse: collapse;">
                <thead>
                    <tr style="border-bottom: 2px solid #333; text-align: left;">
                        <th style="padding: 0.5rem;">Rank</th>
                        <th style="padding: 0.5rem;">User</th>
                        <th style="padding: 0.5rem;">Score</th>
                    </tr>
                </thead>
                <tbody>
                    ${results.map((r, i) => `
                        <tr style="border-bottom: 1px solid #ccc; ${r.userName === app.currentUser.displayName ? 'background-color: #e0eafb;' : ''}">
                            <td style="padding: 0.5rem;">${i + 1}</td>
                            <td style="padding: 0.5rem;">${r.userName} ${r.userName === app.currentUser.displayName ? '(You)' : ''}</td>
                            <td style="padding: 0.5rem;">${r.score}</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        `;
    } catch (e) {
        // FIX: Add guard clause
        if (container) container.innerHTML = '<p>Error loading results.</p>';
    }
}

// --- START APP ---
document.addEventListener('DOMContentLoaded', () => {
    const sessionUser = sessionStorage.getItem('eventAppUser');
    if (sessionUser) {
        app.currentUser = JSON.parse(sessionUser);

        // --- THIS IS THE FIX for redirect on refresh ---
        const activeTestId = sessionStorage.getItem('currentTestId');

        if (activeTestId && app.currentUser.role === 'user') {
            // If a test was in progress, go right back to it
            handleStartOrResumeTest(activeTestId);
        } else {
            // Otherwise, go to the normal dashboard
            renderView(app.currentUser.role === 'admin' ? 'adminDashboard' : 'userDashboard');
        }
        // --- END FIX ---

    } else {
        renderView('login');
    }

    document.body.addEventListener('click', handleGlobalClick);
});

