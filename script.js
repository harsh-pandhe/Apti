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
// Replaces all Firebase calls
async function api(endpoint, method = 'GET', body = null) {
    const options = {
        method,
        headers: { 'Content-Type': 'application/json' },
    };
    if (body) options.body = JSON.stringify(body);

    try {
        const response = await fetch(`/api${endpoint}`, options);
        if (!response.ok) {
            const error = await response.json();
            throw new Error(error.message || 'Server error');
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
    // FIX: Wrap in a setTimeout(0) to wait for the DOM to update
    // This prevents the "Cannot set properties of null" error
    setTimeout(() => {
        switch (viewName) {
            case 'login':
                addLoginEventListeners(); // NEW: Add listeners for login page
                break;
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
        }
    }, 0); // This 0ms timeout waits for the next "tick", allowing the DOM to render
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

    const target = e.target.closest('button, a'); // CHANGED: Added 'a' for anchor links
    if (!target) return;

    const action = target.dataset.action;
    const id = target.dataset.id;
    const view = target.dataset.view;
    const testid = target.dataset.testid;

    switch (action) {
        // Auth & Nav
        case 'navigate': renderView(view); break;
        case 'login': handleLogin(); break;
        case 'toggle-password': togglePasswordVisibility(e); break; // NEW: Password toggle
        case 'logout':
            app.currentUser = null;
            sessionStorage.removeItem('eventAppUser');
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
        case 'start-test': handleStartOrResumeTest(id); break; // <-- FIX: Renamed this function call
        case 'submit-test': handleSubmitTest(false, id); break;
        case 'view-leaderboard': renderView('leaderboard', id); break;
    }
}

// ... existing code ... */
// --- LOGIN LOGIC ---
function renderLoginView() {
    // CHANGED: Wrapped in a container for new bg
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
                
                <!-- REMOVED: Checkbox and Forgot Password -->
                
                <button data-action="login" class="btn btn-primary btn-full" style="margin-top: 1.5rem;">SIGN IN</button>
                
                <!-- REMOVED: Register Link -->
            </div>
            <div class="login-illustration-wrapper">
                <!-- Illustration is now a background image -->
            </div>
        </div>
      </div>
    `;
}

function addLoginEventListeners() {
    // This function will add event listeners specific to the login view if needed
    // For example, the password toggle functionality
    const passwordInput = document.getElementById('password');
    const toggleButton = document.querySelector('[data-action="toggle-password"]');

    if (passwordInput && toggleButton) {
        toggleButton.onclick = (e) => {
            e.preventDefault(); // Prevent form submission if button is inside form
            if (passwordInput.type === 'password') {
                passwordInput.type = 'text';
                toggleButton.innerHTML = '<span class="icon">🙈</span>';
            } else {
                passwordInput.type = 'password';
                toggleButton.innerHTML = '<span class="icon">👁️</span>';
            }
        };
    }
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

// NEW: Toggle password visibility
function togglePasswordVisibility(e) {
    const passwordInput = e.target.closest('.password-input-group').querySelector('.form-input');
    const toggleButton = e.target.closest('.toggle-password-visibility');
    if (passwordInput.type === 'password') {
        passwordInput.type = 'text';
        toggleButton.innerHTML = '<span class="icon">🙈</span>'; // Changed icon
    } else {
        passwordInput.type = 'password';
        toggleButton.innerHTML = '<span class="icon">👁️</span>'; // Changed icon
    }
}

// --- ADMIN: DASHBOARD ---
function renderAdminDashboard() {
    const content = `
        <h3 class="h3">Welcome, Admin!</h3>
        <p>You can manage users, create tests, and view results from the sidebar.</p>
    `;
    return getDashboardWrapper('Dashboard', content);
}

// --- ADMIN: USER MANAGEMENT ---
function renderAdminUserManagement() {
    const content = `
        <div class="grid-3">
            <div class="card">
                <h3 class="h3">Create New User</h3>
                <div class="form-group">
                    <label for="new-displayName" class="form-label">Display Name</label>
                    <input type="text" id="new-displayName" class="form-input">
                </div>
                <div class="form-group">
                    <label for="new-username" class="form-label">Username</label>
                    <input type="text" id="new-username" class="form-input">
                </div>
                <div class="form-group">
                    <label for="new-password" class="form-label">Password</label>
                    <input type="password" id="new-password" class="form-input">
                </div>
                <div class="form-group">
                    <label for="new-role" class="form-label">Role</label>
                    <select id="new-role" class="form-select">
                        <option value="user">User</option>
                        <option value="admin">Admin</option>
                    </select>
                </div>
                <button data-action="create-user" class="btn btn-primary btn-full">Create User</button>
            </div>
            <div class="card">
                <h3 class="h3">Current Users</h3>
                <div id="user-list-container">${getLoadingSpinner()}</div>
            </div>
        </div>
    `;
    return getDashboardWrapper('User Management', content);
}

async function loadUsersForAdmin() {
    const container = document.getElementById('user-list-container');
    try {
        const users = await api('/users');
        if (users.length === 0) {
            container.innerHTML = '<p>No users found.</p>';
            return;
        }
        container.innerHTML = users.map(user => `
            <div class="card" style="display: flex; justify-content: space-between; align-items: center;">
                <div>
                    <strong>${user.displayName}</strong> (${user.username}) - ${user.role}
                </div>
                <button data-action="delete-user" data-id="${user.id}" class="btn btn-danger btn-small" ${user.id === app.currentUser.id ? 'disabled' : ''}>
                    Delete
                </button>
            </div>
        `).join('');
    } catch (e) {
        // FIX: Add guard clause
        if (container) container.innerHTML = '<p>Error loading users.</p>';
    }
}

async function handleCreateUser() {
    const displayName = document.getElementById('new-displayName').value;
    const username = document.getElementById('new-username').value;
    const password = document.getElementById('new-password').value;
    const role = document.getElementById('new-role').value;

    try {
        await api('/users', 'POST', { displayName, username, password, role });
        showToast('User created!', 'success');
        loadUsersForAdmin(); // Refresh list
        // Clear form
        document.getElementById('new-displayName').value = '';
        document.getElementById('new-username').value = '';
        document.getElementById('new-password').value = '';
    } catch (e) { /* Error toast handled by api() */ }
}

async function handleDeleteUser(id) {
    if (!id) return;
    try {
        await api(`/users/${id}`, 'DELETE');
        showToast('User deleted', 'success');
        loadUsersForAdmin(); // Refresh list
    } catch (e) { /* Error toast handled by api() */ }
}

// --- ADMIN: TEST CREATION ---
function renderAdminTestCreation(testToEdit = null) {
    const isEditing = !!testToEdit;
    const questions = isEditing ? testToEdit.questions : [];

    const content = `
        <div class="grid-3">
            <!-- CHANGED: Added 'scrollable-card' class -->
            <div class="card scrollable-card">
                <h3 class="h3">Tests</h3>
                <div id="test-list-container">${getLoadingSpinner()}</div>
            </div>
            <!-- CHANGED: Added 'scrollable-card' class -->
            <div class="card scrollable-card">
                <h3 class="h3">${isEditing ? 'Edit Test' : 'Create New Test'}</h3>
                <div class="form-group">
                    <label for="test-title" class="form-label">Test Title</label>
                    <input type="text" id="test-title" class="form-input" value="${isEditing ? testToEdit.title : ''}">
                </div>
                <div class="grid-2">
                    <div class="form-group">
                        <label for="test-duration" class="form-label">Overall Duration (Mins)</label>
                        <input type="number" id="test-duration" class="form-input" value="${isEditing ? testToEdit.overallDurationMinutes : '30'}">
                    </div>
                    <div class="form-group">
                        <label for="test-interval" class="form-label">Interruption Interval (Mins)</label>
                        <input type="number" id="test-interval" class="form-input" value="${isEditing ? testToEdit.interruptIntervalMinutes : '5'}">
                    </div>
                </div>
                <div class="form-group">
                    <label for="test-interrupt-options" class="form-label">Interruption Options (comma-separated)</label>
                    <input type="text" id="test-interrupt-options" class="form-input" value="${isEditing ? testToEdit.interruptOptions.join(', ') : 'Option 1, Option 2, Option 3'}">
                </div>
                
                <hr style="margin: 1.5rem 0;">
                <h3 class="h3">Questions</h3>
                <div id="questions-container">
                    ${questions.map((q, i) => getQuestionField(i, q)).join('')}
                    ${questions.length === 0 ? getQuestionField(0) : ''}
                </div>
                
                <div style="display: flex; justify-content: space-between; margin-top: 1rem;">
                    <button data-action="add-question" class="btn btn-secondary">+ Add Question</button>
                    <button data-action="save-test" data-id="${isEditing ? testToEdit.id : ''}" class="btn btn-primary">
                        ${isEditing ? 'Save Changes' : 'Create Test'}
                    </button>
                </div>
            </div>
        </div>
    `;
    return getDashboardWrapper('Test Creator', content);
}

function getQuestionField(index, data = null) {
    return `
    <div class="question-field" data-question-index="${index}">
        <label class="form-label" style="font-weight: 600;">Question ${index + 1}</label>
        <div class="form-group">
            <label class="form-label">Question Text</label>
            <textarea class="form-textarea q-text">${data ? data.q : ''}</textarea>
        </div>
        <div class="grid-2">
            <div class="form-group">
                <label class="form-label">Correct Answer</label>
                <input type="text" class="form-input correct-answer-input q-ans" value="${data ? data.ans : ''}">
            </div>
            <div class="form-group">
                <label class="form-label">Marks</label>
                <input type="number" class="form-input q-marks" value="${data ? data.marks : '1'}" min="1">
            </div>
        </div>
        <div class="form-group">
            <label class="form-label">Other Options (max 3)</label>
            <input type="text" class="form-input q-opt" placeholder="Option 2" value="${data && data.opts[0] ? data.opts[0] : ''}">
            <input type="text" class="form-input q-opt" placeholder="Option 3" value="${data && data.opts[1] ? data.opts[1] : ''}" style="margin-top: 0.5rem;">
            <input type="text" class="form-input q-opt" placeholder="Option 4" value="${data && data.opts[2] ? data.opts[2] : ''}" style="margin-top: 0.5rem;">
        </div>
    </div>
    `;
}

function addQuestionField() {
    const container = document.getElementById('questions-container');
    const newIndex = container.children.length;
    container.insertAdjacentHTML('beforeend', getQuestionField(newIndex));
}

async function handleSaveTest(id) {
    const title = document.getElementById('test-title').value;
    const overallDurationMinutes = parseInt(document.getElementById('test-duration').value);
    const interruptIntervalMinutes = parseInt(document.getElementById('test-interval').value);
    const interruptOptions = document.getElementById('test-interrupt-options').value.split(',').map(s => s.trim()).filter(s => s);

    const questions = [];
    document.querySelectorAll('.question-field').forEach(field => {
        const q = field.querySelector('.q-text').value;
        const ans = field.querySelector('.q-ans').value;
        const marks = parseInt(field.querySelector('.q-marks').value);
        const opts = Array.from(field.querySelectorAll('.q-opt')).map(input => input.value).filter(opt => opt);
        if (q && ans) {
            questions.push({ q, ans, opts, marks: marks || 1 });
        }
    });

    if (!title || questions.length === 0) {
        return showToast('Title and at least one question are required', 'error');
    }

    const testData = {
        title, overallDurationMinutes, interruptIntervalMinutes, interruptOptions,
        questions: JSON.stringify(questions) // Send as string
    };
    if (id) testData.id = id; // Add id if we are editing

    try {
        await api('/tests', 'POST', testData);
        showToast(id ? 'Test updated!' : 'Test created!', 'success');
        renderView('adminTestCreation');
    } catch (e) { /* Error toast handled by api() */ }
}

async function loadTestsForAdmin() {
    const container = document.getElementById('test-list-container');
    try {
        const tests = await api('/tests');
        if (tests.length === 0) {
            container.innerHTML = '<p>No tests created.</p>';
            return;
        }
        container.innerHTML = tests.map(test => `
            <div class="card" style="display: flex; justify-content: space-between; align-items: center;">
                <div>
                    <strong>${test.title}</strong>
                    <p>${test.questions.length} Questions</p>
                </div>
                <div>
                    <button data-action="edit-test" data-id="${test.id}" class="btn btn-secondary btn-small">Edit</button>
                    <button data-action="delete-test" data-id="${test.id}" class="btn btn-danger btn-small" style="margin-left: 0.5rem;">Delete</button>
                </div>
            </div>
        `).join('');
    } catch (e) {
        // FIX: Add guard clause
        if (container) container.innerHTML = '<p>Error loading tests.</p>';
    }
}

async function handleDeleteTest(id) {
    if (!id) return;
    try {
        await api(`/tests/${id}`, 'DELETE');
        showToast('Test deleted', 'success');
        loadTestsForAdmin(); // Refresh list
    } catch (e) { /* Error toast handled by api() */ }
}

// --- ADMIN: TEST ASSIGNMENT ---
function renderAdminTestAssignment() {
    const content = `
        <div class="grid-3">
            <div class="card">
                <h3 class="h3">Assign Test</h3>
                <div class="form-group">
                    <label for="select-test" class="form-label">Select Test</label>
                    <select id="select-test" class="form-select">
                        <option>Loading...</option>
                    </select>
                </div>
                <div class="form-group">
                    <label class="form-label">Select Users</label>
                    <div id="select-users-container" style="height: 200px; overflow-y: auto; border: 1px solid #ccc; padding: 0.5rem; border-radius: 6px;">
                        ${getLoadingSpinner()}
                    </div>
                </div>
                <button data-action="assign-test" class="btn btn-primary btn-full">Assign Test</button>
            </div>
            <div class="card">
                <h3 class="h3">Current Assignments</h3>
                <div id="assigned-list-container">${getLoadingSpinner()}</div>
            </div>
        </div>
    `;
    return getDashboardWrapper('Test Assignment', content);
}

async function loadTestsAndUsersForAssignment() {
    // Load tests
    try {
        const tests = await api('/tests');
        const testSelect = document.getElementById('select-test');
        if (tests.length === 0) {
            testSelect.innerHTML = '<option value="">No tests created</option>';
        } else {
            testSelect.innerHTML = tests.map(test => `<option value="${test.id}">${test.title}</option>`).join('');
        }
    } catch (e) { /* ... */ }

    // Load users
    try {
        const users = await api('/users');
        const userContainer = document.getElementById('select-users-container');
        const justUsers = users.filter(u => u.role === 'user');
        if (justUsers.length === 0) {
            userContainer.innerHTML = '<p>No users found.</p>';
        } else {
            userContainer.innerHTML = justUsers.map(user => `
                <label style="display: block; padding: 0.25rem;">
                    <input type="checkbox" class="user-checkbox" value="${user.id}">
                    ${user.displayName} (${user.username})
                </label>
            `).join('');
        }
    } catch (e) { /* ... */ }

    loadCurrentAssignments();
}

async function loadCurrentAssignments() {
    const container = document.getElementById('assigned-list-container');
    try {
        const assignments = await api('/assignments');
        if (assignments.length === 0) {
            container.innerHTML = '<p>No assignments yet.</p>';
            return;
        }
        // Group by test
        const byTest = assignments.reduce((acc, a) => {
            if (!acc[a.testTitle]) acc[a.testTitle] = [];
            acc[a.testTitle].push(a);
            return acc;
        }, {});

        container.innerHTML = Object.entries(byTest).map(([title, results]) => `
            <div class="card">
                <strong>${title}</strong>
                <ul>
                    ${results.map(r => `
                        <li>
                            ${r.userName} - ${r.status}
                            ${r.status === 'completed' ? ` (Score: ${r.score})` : ''}
                        </li>
                    `).join('')}
                </ul>
            </div>
        `).join('');

    } catch (e) {
        // FIX: Add guard clause
        if (container) container.innerHTML = '<p>Error loading assignments.</p>';
    }
}

async function handleAssignTest() {
    const testId = document.getElementById('select-test').value;
    const userIds = Array.from(document.querySelectorAll('.user-checkbox:checked')).map(cb => cb.value);

    if (!testId || userIds.length === 0) {
        return showToast('Select a test and at least one user', 'error');
    }

    try {
        await api('/assign', 'POST', { testId, userIds });
        showToast('Test assigned!', 'success');
        loadCurrentAssignments(); // Refresh list
    } catch (e) { /* Error toast handled by api() */ }
}

// --- ADMIN: RESULTS & LEADERBOARD ---
function renderAdminResults() {
    const content = `
        <div class="grid-3">
            <div class="card">
                <h3 class="h3">Select Test</h3>
                <div id="test-results-list">${getLoadingSpinner()}</div>
            </div>
            <div class="card">
                <h3 class="h3">Results</h3>
                <div id="results-display-container">
                    <p>Select a test to view results.</p>
                </div>
            </div>
        </div>
    `;
    return getDashboardWrapper('Results & Leaderboard', content);
}

async function loadTestsForResults() {
    const container = document.getElementById('test-results-list');
    try {
        const tests = await api('/tests');
        if (tests.length === 0) {
            container.innerHTML = '<p>No tests found.</p>';
            return;
        }
        container.innerHTML = tests.map(test => `
            <div class="card" style="display: flex; justify-content: space-between; align-items: center;">
                <strong>${test.title}</strong>
                <div>
                    <button data-action="view-results" data-id="${test.id}" class="btn btn-primary btn-small">View</button>
                    <button data-action="launch-leaderboard" data-id="${test.id}" class="btn btn-secondary btn-small" style="margin-left: 0.5rem;" ${test.isLaunched ? 'disabled' : ''}>
                        ${test.isLaunched ? 'Launched' : 'Launch'}
                    </button>
                </div>
            </div>
        `).join('');
    } catch (e) {
        // FIX: Add guard clause
        if (container) container.innerHTML = '<p>Error loading tests.</p>';
    }
}

async function loadTestResults(testId) {
    const container = document.getElementById('results-display-container');
    container.innerHTML = getLoadingSpinner();
    try {
        const results = await api(`/leaderboard/${testId}`);
        if (results.length === 0) {
            container.innerHTML = '<p>No completed results for this test yet.</p>';
            return;
        }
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
                        <tr style="border-bottom: 1px solid #ccc;">
                            <td style="padding: 0.5rem;">${i + 1}</td>
                            <td style="padding: 0.5rem;">${r.userName}</td>
                            <td style="padding: 0.5rem;">${r.score}</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        `;
    } catch (e) {
        // FIX: Add guard clause
        const container = document.getElementById('results-display-container');
        if (container) container.innerHTML = '<p>Error loading results.</p>';
    }
}

async function handleLaunchLeaderboard(testId) {
    try {
        await api(`/leaderboard/${testId}/launch`, 'POST');
        showToast('Leaderboard launched!', 'success');
        loadTestsForResults(); // Refresh list
    } catch (e) { /* Error toast handled by api() */ }
}

// --- USER: DASHBOARD ---
function renderUserDashboard() {
    const content = `
        <h3 class="h3">Pending Tests</h3>
        <div id="pending-tests-container" class="grid-2">
            ${getLoadingSpinner()}
        </div>
        <hr style="margin: 2rem 0;">
        <h3 class="h3">Completed Tests</h3>
        <div id="completed-tests-container" class="grid-2">
            ${getLoadingSpinner()}
        </div>
    `;
    return getDashboardWrapper('My Dashboard', content);
}

async function loadUserTests() {
    const pendingContainer = document.getElementById('pending-tests-container');
    const completedContainer = document.getElementById('completed-tests-container');
    try {
        // This call will now work because app.currentUser.id is defined
        const tests = await api(`/user/${app.currentUser.id}/tests`);

        let pendingHtml = '', completedHtml = '';

        if (tests.length === 0) {
            pendingContainer.innerHTML = '<p>You have no tests assigned.</p>';
            completedContainer.innerHTML = '<p>No completed tests.</p>';
            return;
        }

        tests.forEach(test => {
            if (test.status === 'pending' || test.status === 'started') {
                const isStarted = test.status === 'started';
                pendingHtml += `
                    <div class="card test-card-pending">
                        <h3>${test.title}</h3>
                        <p>${test.questions.length} Questions, ${test.overallDurationMinutes} Mins</p>
                        <p>Status: ${isStarted ? 'In Progress' : 'Not Started'}</p>
                        <button data-action="start-test" data-id="${test.id}" class="btn btn-primary" style="margin-top: 1rem;">
                            ${isStarted ? 'Resume Test' : 'Start Test'}
                        </button>
                    </div>
                `;
            } else { // completed
                completedHtml += `
                    <div class="card test-card-completed">
                        <h3>${test.title}</h3>
                        <p><strong>Score: ${test.score}</strong></p>
                        ${test.isLaunched ? `
                        <button data-action="view-leaderboard" data-id="${test.testId}" class="btn btn-secondary" style="margin-top: 1rem;">
                            View Leaderboard
                        </button>
                        ` : `
                        <p style="margin-top: 1rem;">Leaderboard not launched yet.</p>
                        `}
                    </div>
                `;
            }
        });

        pendingContainer.innerHTML = pendingHtml || '<p>No pending tests.</p>';
        completedContainer.innerHTML = completedHtml || '<p>No completed tests.</p>';

    } catch (e) {
        // FIX: Add guard clauses to prevent crash on navigation
        console.error(e); // Log the actual error
        if (pendingContainer) {
            pendingContainer.innerHTML = '<p>Error loading tests.</p>';
        }
        if (completedContainer) {
            completedContainer.innerHTML = '<p>Error loading tests.</p>';
        }
    }
}

// --- USER: TEST TAKING ---

function renderUserTestTaking(data) {
    // Save current test data to global state
    app.currentTest = data;
    const { test, userTest } = data;

    // Helper to shuffle options
    const shuffle = (array) => {
        let newArr = [...array]; // Create a copy
        for (let i = newArr.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [newArr[i], newArr[j]] = [newArr[j], newArr[i]];
        }
        return newArr;
    };

    // Find saved answers
    const savedAnswers = userTest.answers ? JSON.parse(userTest.answers) : [];

    const questionsHtml = test.questions.map((q, index) => {
        const options = shuffle([...q.opts, q.ans]); // Combine and shuffle
        const savedAnswer = savedAnswers.find(a => a.qIndex === index);

        return `
            <div class="card question-card">
                <h3 class="h3">Question ${index + 1} (${q.marks} Mark${q.marks > 1 ? 's' : ''})</h3>
                <p style="font-size: 1.1rem; margin-bottom: 1rem;">${q.q}</p>
                <div class="question-options">
                    ${options.map(opt => `
                        <label style="display: block; padding: 0.5rem; margin: 0.25rem 0; border: 1px solid #eee; border-radius: 6px; cursor: pointer;">
                            <input type="radio" name="q_${index}" value="${opt}" ${savedAnswer && savedAnswer.selected === opt ? 'checked' : ''}>
                            <span style="margin-left: 0.5rem;">${opt}</span>
                        </label>
                    `).join('')}
                </div>
            </div>
        `;
    }).join('');

    // We don't use the standard sidebar for the test
    return `
        <div class="test-taking-layout" style="max-width: 900px; margin: 2rem auto;">
            <div class="top-bar" style="border-radius: 8px 8px 0 0;">
                <h2 class="h2">${test.title}</h2>
                <div>
                    <span id="interval-timer" style="margin-right: 1rem; font-weight: 500;"></span>
                    <strong style="font-size: 1.25rem;">Time Left: <span id="overall-timer">--:--</span></strong>
                </div>
            </div>
            <div class="main-content">
                <form id="test-form">
                    ${questionsHtml}
                    <button data-action="submit-test" data-id="${userTest.id}" class="btn btn-primary btn-full" style="padding: 1rem; font-size: 1.25rem; margin-top: 1rem;">
                        Submit Final Answers
                    </button>
                </form>
            </div>
        </div>
    `;
}

async function handleStartOrResumeTest(userTestId) {
    try {
        // This fetches the test data
        // FIX: Added the missing '/api' prefix
        const data = await api('/test/' + userTestId); // <-- FIX: This was the bug from before

        if (data && data.test && data.userTest) {
            renderView('userTestTaking', data);
        } else {
            throw new Error('Invalid test data received from server.');
        }
    } catch (e) {
        console.error('Failed to start test', e);
        showToast('Error starting test.', 'error');
    }
}

function startTest(data) {
    const { userTest, test } = data;

    // 1. Overall Timer
    const totalDuration = test.overallDurationMinutes * 60 * 1000;
    const startTime = userTest.startTime;
    const endTime = startTime + totalDuration;

    function updateOverallTimer() {
        const remaining = endTime - Date.now();
        if (remaining <= 0) {
            const timerEl = document.getElementById('overall-timer');
            if (timerEl) timerEl.textContent = '00:00';
            handleSubmitTest(true, userTest.id); // Force submit
            return;
        }
        const minutes = Math.floor(remaining / 60000);
        const seconds = Math.floor((remaining % 60000) / 1000);
        const timerEl = document.getElementById('overall-timer');
        if (timerEl) timerEl.textContent = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
        app.testOverallTimer = setTimeout(updateOverallTimer, 1000);
    }
    if (app.testOverallTimer) clearTimeout(app.testOverallTimer);
    updateOverallTimer();

    // 2. Interruption Timer
    const intervalDuration = test.interruptIntervalMinutes * 60; // in seconds
    let intervalTimeLeft = intervalDuration;

    function updateIntervalTimer() {
        if (intervalTimeLeft <= 0) {
            triggerInterruption(test.interruptOptions);
            return; // Stop timer until modal is closed
        }
        intervalTimeLeft--;
        const minutes = Math.floor(intervalTimeLeft / 60);
        const seconds = intervalTimeLeft % 60;
        const timerEl = document.getElementById('interval-timer');
        if (timerEl) timerEl.textContent = `Next Interruption: ${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
        app.testIntervalTimer = setTimeout(updateIntervalTimer, 1000);
    }
    if (app.testIntervalTimer) clearTimeout(app.testIntervalTimer);
    updateIntervalTimer();

    // 3. Auto-save answers
    const form = document.getElementById('test-form');
    if (form) {
        form.addEventListener('change', saveAnswers);
    }
}

async function saveAnswers() {
    if (!app.currentTest) return;
    const userTestId = app.currentTest.userTest.id;
    const answers = [];
    const form = document.getElementById('test-form');
    if (!form) return;

    const qCount = app.currentTest.test.questions.length;
    for (let i = 0; i < qCount; i++) {
        const selected = form.querySelector(`input[name="q_${i}"]:checked`);
        if (selected) {
            answers.push({ qIndex: i, selected: selected.value });
        }
    }

    try {
        // Don't await, just fire and forget
        api(`/test/${userTestId}/answers`, 'PUT', { answers: JSON.stringify(answers) });
    } catch (e) { console.error('Error auto-saving'); }
}

async function handleSubmitTest(isForced, userTestId) {
    if (!userTestId) userTestId = app.currentTest.userTest.id;

    // Clear timers
    if (app.testIntervalTimer) clearInterval(app.testIntervalTimer);
    if (app.testOverallTimer) clearTimeout(app.testOverallTimer);

    if (!isForced) {
        // Save final answers before submitting
        await saveAnswers();
    }

    try {
        const { score } = await api(`/test/${userTestId}/submit`, 'POST');
        showModal('Test Submitted!', `
            <p>Your test has been successfully submitted.</p>
            <h2 class="h2" style="margin-top: 1rem;">Your Score: ${score}</h2>
        `, false);
        setTimeout(() => {
            document.getElementById('global-modal')?.remove();
            renderView('userDashboard');
        }, 4000);
    } catch (e) {
        showToast('Error submitting test!', 'error');
    }
}

function triggerInterruption(options) {
    // 1. Pause timers
    if (app.testIntervalTimer) clearTimeout(app.testIntervalTimer);
    if (app.testOverallTimer) clearTimeout(app.testOverallTimer);

    // 2. Play buzzer
    playBuzzer();

    // 3. Create wheel sections
    // Ensure we have 6 sections by repeating the options
    let wheelOptions = [];
    if (options.length === 0) options = ['No Prize', 'Spin Again']; // Fallback
    for (let i = 0; i < 6; i++) {
        wheelOptions.push(options[i % options.length]);
    }

    const wheelHtml = wheelOptions.map((opt, i) => `
        <div class="sec">
            <span class="wheel-option-text">${opt}</span>
        </div>
    `).join('');

    // 4. Show modal with NEW wheel
    const modalContent = `
        <div style="text-align: center;">
            <h2 class="h2">Interruption!</h2>
            <div id="wheel-wrapper">
                <div id="wheel">
                    <div id="inner-wheel">
                        ${wheelHtml}
                    </div>
                    <div id="spin">
                        <div id="inner-spin"></div>
                    </div>
                    <div id="shine"></div>
                </div>
                <div id="wheel-txt"></div>
            </div>
            <button data-action="close-wheel" class="btn btn-primary" style="margin-top: 1rem; display: none;">Close</button>
        </div>
    `;
    showModal('Interruption', modalContent, false);

    // 5. Spin the wheel
    // We bind the click handler to the spin button *inside* the modal
    // For this app, we'll just spin it automatically.
    setTimeout(handleWheelSpin, 100);
}

// NEW: Wheel Spin Logic
function handleWheelSpin() {
    // Disable spin button
    const spinBtn = document.getElementById('spin');
    if (spinBtn) spinBtn.style.pointerEvents = 'none';

    // Get the options from the wheel
    const sections = document.querySelectorAll('#inner-wheel .sec .wheel-option-text');
    const options = Array.from(sections).map(s => s.textContent);

    // Calculate result
    const degree = 1800; // 5 full spins
    const extraDegree = Math.floor(Math.random() * 360);
    const totalDegree = degree + extraDegree;

    // Calculate the winning segment
    // Each segment is 60 degrees (360 / 6)
    // The "pointer" is at 0 degrees (top-center)
    // We must adjust for the 360deg spin to find the slice
    const winningDegree = (360 - (extraDegree % 360));
    // Find the index (0-5)
    // 0-59deg = index 5 (item 6)
    // 60-119deg = index 4 (item 5)
    // etc.
    const winningIndex = 5 - Math.floor(winningDegree / 60);
    const winningOption = options[winningIndex];

    // Spin the wheel
    const innerWheel = document.getElementById('inner-wheel');
    if (innerWheel) {
        innerWheel.style.transform = `rotate(${totalDegree}deg)`;
    }

    // After 6 seconds, show the result
    setTimeout(() => {
        const txt = document.getElementById('wheel-txt');
        if (txt) txt.textContent = `You got: ${winningOption}!`;

        const closeBtn = document.querySelector('button[data-action="close-wheel"]');
        if (closeBtn) closeBtn.style.display = 'inline-block';

    }, 6000); // Match CSS transition
}


// --- USER: LEADERBOARD ---
function renderLeaderboard(testId) {
    const content = `
        <div class="card">
            <h3 class="h3" id="leaderboard-title">Leaderboard</h3>
            <div id="leaderboard-container">${getLoadingSpinner()}</div>
            <button data-action="navigate" data-view="userDashboard" class="btn btn-secondary" style="margin-top: 1rem;">
                &larr; Back to Dashboard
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
            if (test) document.getElementById('leaderboard-title').textContent = `Leaderboard: ${test.title}`;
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
        renderView(app.currentUser.role === 'admin' ? 'adminDashboard' : 'userDashboard');
    } else {
        renderView('login');
    }

    document.body.addEventListener('click', handleGlobalClick);
});



