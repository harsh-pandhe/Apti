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
        const tests = await api(`/user/${app.currentUser.id}/tests`);

        let pendingHtml = '', completedHtml = '';

        if (tests.length === 0) {
            if (pendingContainer) pendingContainer.innerHTML = '<p>You have no tests assigned.</p>';
            if (completedContainer) completedContainer.innerHTML = '<p>No completed tests.</p>';
            return;
        }

        tests.forEach(test => {
            // This test object now correctly has a .title property from the server
            const title = test.title || 'Test'; // Fallback just in case
            if (test.status === 'pending' || test.status === 'started') {
                const isStarted = test.status === 'started';
                pendingHtml += `
                    <div class="card test-card-pending">
                        <h3>${title}</h3>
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
                        <h3>${title}</h3>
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

        if (pendingContainer) pendingContainer.innerHTML = pendingHtml || '<p>No pending tests.</p>';
        if (completedContainer) completedContainer.innerHTML = completedHtml || '<p>No completed tests.</p>';

    } catch (e) {
        console.error(e);
        if (pendingContainer) pendingContainer.innerHTML = '<p>Error loading tests.</p>';
        if (completedContainer) completedContainer.innerHTML = '<p>Error loading tests.</p>';
    }
}

// --- USER: TEST TAKING ---

async function handleStartOrResumeTest(userTestId) {
    try {
        const data = await api('/test/' + userTestId);
        if (data && data.test && data.userTest) {
            // Save the current test ID to session storage
            // This allows us to rejoin the test on refresh
            sessionStorage.setItem('currentTestId', data.userTest.id);
            renderView('userTestTaking', data);
        } else {
            throw new Error('Invalid test data received from server.');
        }
    } catch (e) {
        console.error('Failed to start test', e);
        sessionStorage.removeItem('currentTestId'); // Clear invalid test ID
        showToast('Error starting test.', 'error');
    }
}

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
                <h3 class="h3">Question ${index + 1} <span class="question-marks">(${q.marks} Mark${q.marks > 1 ? 's' : ''})</span></h3>
                <p class="question-text">${q.q}</p>
                <div class="question-options">
                    ${options.map(opt => `
                        <label class="option-label">
                            <input type="radio" name="q_${index}" value="${opt}" ${savedAnswer && savedAnswer.selected === opt ? 'checked' : ''}>
                            <span class="option-text">${opt}</span>
                        </label>
                    `).join('')}
                </div>
            </div>
        `;
    }).join('');

    // We don't use the standard sidebar for the test
    return `
        <div class="test-taking-layout">
            <div class="top-bar test-header">
                <h2 class="h2">${test.title}</h2>
                <div>
                    <span id="interval-timer" class="timer-display"></span>
                    <strong class="timer-display timer-main">Time Left: <span id="overall-timer">--:--</span></strong>
                </div>
            </div>
            <!-- UPDATED: Removed 'main-content' class to fix padding -->
            <div class="test-content">
                <form id="test-form">
                    ${questionsHtml}
                    <button data-action="submit-test" data-id="${userTest.id}" class="btn btn-primary btn-full btn-submit-test">
                        Submit Final Answers
                    </button>
                </form>
            </div>
        </div>
    `;
}


function startTest(data) {
    const { userTest, test } = data;

    // 1. Overall Timer (Persistent)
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

    // 2. Interruption Timer (Persistent & Randomized)
    const maxIntervalSeconds = test.interruptIntervalMinutes * 60;

    // Check if we already have a persistent trigger time
    let nextInterruptTime = sessionStorage.getItem(`test_${userTest.id}_interruptTime`);

    if (!nextInterruptTime) {
        // If not, create a new random one
        const randomSeconds = Math.floor(Math.random() * (maxIntervalSeconds - 1)) + 1; // 1s to Max
        nextInterruptTime = Date.now() + (randomSeconds * 1000);
        sessionStorage.setItem(`test_${userTest.id}_interruptTime`, nextInterruptTime);
    }

    function updateIntervalTimer() {
        const remaining = nextInterruptTime - Date.now();

        if (remaining <= 0) {
            // Time's up! Trigger interruption
            sessionStorage.removeItem(`test_${userTest.id}_interruptTime`); // Clear this timer
            triggerInterruption(test.interruptOptions);
            return; // Stop timer until modal is closed
        }

        const minutes = Math.floor(remaining / 60000);
        const seconds = Math.floor((remaining % 60000) / 1000);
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

    // Clear session storage for this test
    sessionStorage.removeItem(`test_${userTestId}_interruptTime`);
    sessionStorage.removeItem('currentTestId');

    if (!isForced) {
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
    let wheelOptions = [];
    if (!options || options.length === 0) options = ['Continue']; // Fallback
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
    setTimeout(handleWheelSpin, 100);
}

// Wheel Spin Logic
function handleWheelSpin() {
    const spinBtn = document.getElementById('spin');
    if (spinBtn) spinBtn.style.pointerEvents = 'none';

    const sections = document.querySelectorAll('#inner-wheel .sec .wheel-option-text');
    const options = Array.from(sections).map(s => s.textContent);

    const degree = 1800; // 5 full spins
    const extraDegree = Math.floor(Math.random() * 360);
    const totalDegree = degree + extraDegree;

    // Corrected formula for winning segment
    const segmentAngle = 60; // 360 / 6 segments
    const winningDegree = (360 - (extraDegree % 360) + segmentAngle / 2) % 360;
    const winningIndex = Math.floor(winningDegree / segmentAngle);
    // const winningOption = options[winningIndex]; // This line is no longer needed

    const innerWheel = document.getElementById('inner-wheel');
    if (innerWheel) {
        innerWheel.style.transform = `rotate(${totalDegree}deg)`;
    }

    // After 6 seconds, show the result
    setTimeout(() => {
        // **FIX:** Removed the text update.
        // const txt = document.getElementById('wheel-txt');
        // if(txt) txt.textContent = `You got: ${winningOption}!`;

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
        const viewContent = document.getElementById('view-content');
        if (viewContent) viewContent.innerHTML = content;
        // Need to call loadLeaderboardData manually if admin
        setTimeout(() => loadLeaderboardData(testId), 0);
    } else {
        return getDashboardWrapper('Leaderboard', content);
    }
}

async function loadLeaderboardData(testId) {
    const container = document.getElementById('leaderboard-container');
    const titleEl = document.getElementById('leaderboard-title');
    if (!container) return; // Guard clause

    container.innerHTML = getLoadingSpinner();
    try {
        const results = await api(`/leaderboard/${testId}`);
        if (results.length === 0) {
            container.innerHTML = '<p>No completed results for this test yet.</p>';
            return;
        }

        // Find test title (already available in results)
        if (results[0] && results[0].testTitle && titleEl) {
            titleEl.textContent = `Leaderboard: ${results[0].testTitle}`;
        }

        container.innerHTML = `
            <table class="results-table">
                <thead>
                    <tr>
                        <th>Rank</th>
                        <th>User</th>
                        <th>Score</th>
                    </tr>
                </thead>
                <tbody>
                    ${results.map((r, i) => `
                        <tr class="${r.userName === app.currentUser.displayName ? 'current-user-row' : ''}">
                            <td>${i + 1}</td>
                            <td>${r.userName} ${r.userName === app.currentUser.displayName ? '(You)' : ''}</td>
                            <td>${r.score}</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        `;
    } catch (e) {
        if (container) container.innerHTML = '<p>Error loading results.</p>';
    }
}

