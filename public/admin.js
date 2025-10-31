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
            <div class="card scrollable-card">
                <h3 class="h3">Current Users</h3>
                <div id="user-list-container">${getLoadingSpinner()}</div>
            </div>
        </div>
    `;
    return getDashboardWrapper('User Management', content);
}

async function loadUsersForAdmin() {
    const container = document.getElementById('user-list-container');
    if (!container) return; // Guard clause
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
    if (confirm('Are you sure you want to delete this user? This is irreversible.')) {
        try {
            await api(`/users/${id}`, 'DELETE');
            showToast('User deleted', 'success');
            loadUsersForAdmin(); // Refresh list
        } catch (e) { /* Error toast handled by api() */ }
    }
}

// --- ADMIN: TEST CREATION ---
function renderAdminTestCreation(testToEdit = null) {
    const isEditing = !!testToEdit;
    const questions = isEditing ? testToEdit.questions : [];

    const content = `
        <div class="grid-3">
            <div class="card scrollable-card">
                <h3 class="h3">Tests</h3>
                <div id="test-list-container">${getLoadingSpinner()}</div>
            </div>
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
    if (!container) return; // Guard clause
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
        if (container) container.innerHTML = '<p>Error loading tests.</p>';
    }
}

async function handleDeleteTest(id) {
    if (!id) return;
    if (confirm('Are you sure you want to delete this test? This will also delete all user assignments for it.')) {
        try {
            await api(`/tests/${id}`, 'DELETE');
            showToast('Test deleted', 'success');
            loadTestsForAdmin(); // Refresh list
        } catch (e) { /* Error toast handled by api() */ }
    }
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
            <div class="card scrollable-card">
                <h3 class="h3">Current Assignments</h3>
                <div id="assigned-list-container">${getLoadingSpinner()}</div>
            </div>
        </div>
    `;
    return getDashboardWrapper('Test Assignment', content);
}

async function loadTestsAndUsersForAssignment() {
    const testSelect = document.getElementById('select-test');
    const userContainer = document.getElementById('select-users-container');
    if (!testSelect || !userContainer) return;

    // Load tests
    try {
        const tests = await api('/tests');
        if (tests.length === 0) {
            testSelect.innerHTML = '<option value="">No tests created</option>';
        } else {
            testSelect.innerHTML = tests.map(test => `<option value="${test.id}">${test.title}</option>`).join('');
        }
    } catch (e) {
        testSelect.innerHTML = '<option value="">Error loading tests</option>';
    }

    // Load users
    try {
        const users = await api('/users');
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
    } catch (e) {
        userContainer.innerHTML = '<p>Error loading users.</p>';
    }

    loadCurrentAssignments();
}

async function loadCurrentAssignments() {
    const container = document.getElementById('assigned-list-container');
    if (!container) return; // Guard clause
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
            <div class="card scrollable-card">
                <h3 class="h3">Select Test</h3>
                <div id="test-results-list">${getLoadingSpinner()}</div>
            </div>
            <div class="card scrollable-card">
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
    if (!container) return; // Guard clause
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
        if (container) container.innerHTML = '<p>Error loading tests.</p>';
    }
}

async function loadTestResults(testId) {
    const container = document.getElementById('results-display-container');
    if (!container) return; // Guard clause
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

