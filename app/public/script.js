document.addEventListener('DOMContentLoaded', () => {

    // --- STATE & CONSTANTS ---
    let appState = {
        session: JSON.parse(sessionStorage.getItem('timer_app_session')) || null,
        rooms: [],
        users: [],
        socket: null,
        activeRoomId: null, // Track which room the user is actively viewing
        currentPage: 'login' // Track current page
    };

    const WHEEL_COLORS = [
        '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6',
        '#ec4899', '#14b8a6', '#f97316', '#6366f1', '#d946ef'
    ];

    // --- DOM ELEMENTS ---
    const pages = {
        login: document.getElementById('page-login'),
        admin: document.getElementById('page-admin'),
        user: document.getElementById('page-user'), // This is now the user dashboard
        'active-room': document.getElementById('page-active-room') // New page for full-screen timer
    };
    const loginForm = document.getElementById('login-form');
    const loginError = document.getElementById('login-error');
    const adminLogoutBtn = document.getElementById('admin-logout-btn');
    const userLogoutBtn = document.getElementById('user-logout-btn'); // Moved to dashboard

    const createUserForm = document.getElementById('create-user-form');
    const createRoomForm = document.getElementById('create-room-form');
    const userChecklist = document.getElementById('user-checklist');
    const roomList = document.getElementById('room-list'); // Admin room list
    const userRoomList = document.getElementById('user-room-list'); // User dashboard room list

    const wheelModal = document.getElementById('picker-wheel-modal');
    const wheelEl = document.getElementById('wheel');
    const wheelTitle = document.getElementById('picker-title');
    const taskDoneBtn = document.getElementById('task-done-btn');

    // --- API (DATABASE) HELPERS ---

    /**
     * @param {string} endpoint 
     * @param {string} method 
     * @param {object} body 
     * @returns {Promise<any>}
     */
    const api = async (endpoint, method = 'GET', body = null) => {
        const options = {
            method,
            headers: { 'Content-Type': 'application/json' },
        };
        if (body) {
            options.body = JSON.stringify(body);
        }
        try {
            const response = await fetch(endpoint, options);
            if (!response.ok) {
                const err = await response.json();
                throw new Error(err.message || 'API request failed');
            }
            return response.json();
        } catch (error) {
            console.error(`API Error ${method} ${endpoint}:`, error);
            throw error;
        }
    };

    // --- APP INITIALIZATION ---

    function init() {
        // 1. Set up event listeners
        loginForm.addEventListener('submit', handleLogin);
        adminLogoutBtn.addEventListener('click', handleLogout);
        userLogoutBtn.addEventListener('click', handleLogout); // User logout button
        createUserForm.addEventListener('submit', handleCreateUser);
        createRoomForm.addEventListener('submit', handleCreateRoom);
        taskDoneBtn.addEventListener('click', handleTaskDone);

        // 2. Check session and route
        checkSession();
    }

    // --- SOCKET.IO ---
    function initSocket() {
        // Disconnect old socket if it exists
        if (appState.socket) {
            appState.socket.disconnect();
        }

        appState.socket = io();

        appState.socket.on('connect', () => {
            console.log('Socket.io connected:', appState.socket.id);
        });

        // Listen for global room updates (e.g., timer ticks, state changes)
        appState.socket.on('room:update', (updatedRoom) => {
            // Find and update the room in our local state
            const index = appState.rooms.findIndex(r => r._id === updatedRoom._id);
            if (index !== -1) {
                appState.rooms[index] = updatedRoom;
            } else {
                appState.rooms.push(updatedRoom);
            }
            // Re-render the correct page
            rerenderCurrentPage(updatedRoom);
        });

        // Listen for global room list changes (e.g., new room created, room deleted)
        appState.socket.on('rooms:updated', () => {
            // Refetch all rooms and rerender
            if (appState.session) {
                fetchAllRooms();
            }
        });
    }

    function rerenderCurrentPage(updatedRoom = null) {
        if (!appState.session) return;

        switch (appState.currentPage) {
            case 'admin':
                renderAdminRoomList();
                break;
            case 'user':
                renderUserDashboard(appState.session.username);
                break;
            case 'active-room':
                // Only rerender if the update is for the room we're watching
                if (updatedRoom && updatedRoom._id === appState.activeRoomId) {
                    renderActiveRoomView();
                }
                break;
        }
    }

    // --- PAGE ROUTING ---

    function routeTo(pageId) {
        Object.values(pages).forEach(page => page.classList.add('hidden'));
        if (pages[pageId]) {
            pages[pageId].classList.remove('hidden');
            appState.currentPage = pageId;
        }
    }

    async function checkSession() {
        const session = appState.session;
        if (session && session.username) {
            initSocket(); // Connect to socket.io
            await fetchAllRooms(); // Get initial room state

            if (session.username === 'admin') {
                routeTo('admin');
                await renderAdminDashboard();
            } else {
                routeTo('user');
                renderUserDashboard(session.username);
            }
        } else {
            routeTo('login');
        }
    }

    // --- AUTHENTICATION ---

    async function handleLogin(e) {
        e.preventDefault();
        loginError.textContent = '';
        const username = loginForm.username.value;
        const password = loginForm.password.value;

        try {
            const data = await api('/api/login', 'POST', { username, password });
            if (data.success) {
                appState.session = data.user;
                sessionStorage.setItem('timer_app_session', JSON.stringify(data.user));
                checkSession(); // Re-route
            }
        } catch (error) {
            loginError.textContent = error.message || 'Invalid username or password.';
        }
    }

    function handleLogout() {
        sessionStorage.removeItem('timer_app_session');
        appState.session = null;
        if (appState.socket) {
            appState.socket.disconnect();
            appState.socket = null;
        }
        appState.rooms = [];
        appState.users = [];
        appState.activeRoomId = null;

        routeTo('login'); // Use new router
    }

    // --- ADMIN: USER & ROOM CREATION ---

    async function handleCreateUser(e) {
        e.preventDefault();
        const name = createUserForm['new-name'].value;
        const username = createUserForm['new-username'].value;
        const password = createUserForm['new-password'].value;

        try {
            await api('/api/users', 'POST', { name, username, password });
            createUserForm.reset();
            await renderAdminUserChecklist(); // Update the checklist
            alert('User created successfully!');
        } catch (error) {
            alert(error.message || 'Failed to create user.');
        }
    }

    async function handleCreateRoom(e) {
        e.preventDefault();
        const name = createRoomForm['room-name'].value;
        const timerDuration = parseInt(createRoomForm['room-timer'].value, 10);
        const tasks = createRoomForm['room-tasks'].value.split('\n').filter(t => t.trim() !== '');

        const assignedUsers = [];
        document.querySelectorAll('#user-checklist input[type="checkbox"]:checked').forEach(cb => {
            assignedUsers.push(cb.value);
        });

        if (tasks.length === 0) {
            alert('Please add at least one task for the picker wheel.');
            return;
        }

        try {
            await api('/api/rooms', 'POST', { name, timerDuration, tasks, assignedUsers });
            createRoomForm.reset();
            // No need to call renderAdminRoomList, the socket event 'rooms:updated' will trigger it.
            alert('Room created successfully!');
        } catch (error) {
            alert(error.message || 'Failed to create room.');
        }
    }

    async function fetchAllRooms() {
        try {
            const data = await api('/api/rooms');
            if (data.success) {
                appState.rooms = data.rooms;
                rerenderCurrentPage();
            }
        } catch (error) {
            console.error('Failed to fetch rooms:', error);
        }
    }


    // --- ADMIN: DASHBOARD RENDERING ---

    async function renderAdminDashboard() {
        await renderAdminUserChecklist();
        renderAdminRoomList();
    }

    async function renderAdminUserChecklist() {
        try {
            const data = await api('/api/users');
            if (!data.success) return;

            const nonAdminUsers = data.users;
            appState.users = nonAdminUsers;

            if (nonAdminUsers.length === 0) {
                userChecklist.innerHTML = '<p class="text-gray-400">Create users to see them here.</p>';
                return;
            }

            userChecklist.innerHTML = nonAdminUsers.map(user => `
                <label class="flex items-center space-x-2 text-gray-200">
                    <input type="checkbox" value="${user.username}" class="w-4 h-4 text-blue-600 bg-gray-600 border-gray-500 rounded focus:ring-blue-500">
                    <span>${user.name} (${user.username})</span>
                </label>
            `).join('');
        } catch (error) {
            console.error('Failed to render user checklist:', error);
            userChecklist.innerHTML = '<p class="text-red-400">Error loading users.</p>';
        }
    }

    function renderAdminRoomList() {
        const rooms = appState.rooms;

        if (rooms.length === 0) {
            roomList.innerHTML = '<p class="text-gray-400">No rooms created yet.</p>';
            return;
        }

        roomList.innerHTML = rooms.map(room => `
            <div class="p-4 bg-gray-700 rounded-lg">
                <h3 class="text-lg font-semibold">${room.name}</h3>
                <p class="text-sm text-gray-400">Users: ${room.assignedUsers.join(', ') || 'None'}</p>
                <p class="text-sm text-gray-400">Time: ${room.timerDuration}s | Tasks: ${room.tasks.length}</p>
                <p class="text-sm text-gray-300">Status: ${room.isInterrupted ? 'Interrupted' : (room.isTimerRunning ? 'Running' : 'Idle')} | ${room.currentTime}s</p>
                <div class="flex flex-wrap gap-2 mt-4">
                    ${!room.isTimerRunning ? `
                        <button data-id="${room._id}" class="btn-start-timer px-4 py-2 text-sm font-bold text-white bg-green-600 rounded-md hover:bg-green-700">
                            Start Timer
                        </button>
                    ` : `
                        <button data-id="${room._id}" class="btn-interrupt-timer px-4 py-2 text-sm font-bold text-white bg-yellow-500 rounded-md hover:bg-yellow-600 ${room.isInterrupted ? 'opacity-50 cursor-not-allowed' : ''}" ${room.isInterrupted ? 'disabled' : ''}>
                            ${room.isInterrupted ? 'Interrupted' : 'Push Interrupt'}
                        </button>
                    `}
                    <button data-id="${room._id}" class="btn-reset-timer px-4 py-2 text-sm font-bold text-white bg-gray-500 rounded-md hover:bg-gray-600">
                        Reset
                    </button>
                    <button data-id="${room._id}" class="btn-delete-room px-4 py-2 text-sm font-bold text-white bg-red-600 rounded-md hover:bg-red-700">
                        Delete
                    </button>
                </div>
            </div>
        `).join('');

        // Add event listeners to the new buttons
        document.querySelectorAll('.btn-start-timer').forEach(btn => btn.addEventListener('click', () => handleStartTimer(btn.dataset.id)));
        document.querySelectorAll('.btn-interrupt-timer').forEach(btn => btn.addEventListener('click', () => handleInterrupt(btn.dataset.id)));
        document.querySelectorAll('.btn-reset-timer').forEach(btn => btn.addEventListener('click', () => handleResetTimer(btn.dataset.id)));
        document.querySelectorAll('.btn-delete-room').forEach(btn => btn.addEventListener('click', () => handleDeleteRoom(btn.dataset.id)));
    }

    // --- ADMIN: ROOM CONTROLS ---
    // These functions now EMIT to the server.
    // The server will handle logic and broadcast the 'room:update' event,
    // which will trigger the UI update.

    function handleStartTimer(roomId) {
        appState.socket.emit('admin:startTimer', roomId);
    }

    function handleInterrupt(roomId) {
        appState.socket.emit('admin:interrupt', roomId);
    }

    function handleResetTimer(roomId) {
        appState.socket.emit('admin:resetTimer', roomId);
    }

    async function handleDeleteRoom(roomId) {
        if (!confirm('Are you sure you want to delete this room?')) return;
        try {
            await api(`/api/rooms/${roomId}`, 'DELETE');
            // No need to re-render, socket event 'rooms:updated' will handle it.
        } catch (error) {
            alert(error.message || 'Failed to delete room.');
        }
    }

    // --- USER: DASHBOARD RENDERING (NEW) ---

    function renderUserDashboard(username) {
        const rooms = appState.rooms;
        const myRooms = rooms.filter(r => r.assignedUsers.includes(username));

        if (myRooms.length === 0) {
            userRoomList.innerHTML = '<p class="text-gray-400 col-span-full">You have not been assigned to any rooms yet.</p>';
            return;
        }

        userRoomList.innerHTML = myRooms.map(room => {
            let statusText = 'Waiting';
            let statusColor = 'bg-gray-500';

            if (room.isInterrupted) {
                statusText = 'Task Pending!';
                statusColor = 'bg-yellow-500 animate-pulse';
            } else if (room.isTimerRunning) {
                statusText = 'Running';
                statusColor = 'bg-green-500';
            } else if (room.currentTime <= 0 && room.timerDuration > 0) {
                statusText = 'Finished';
                statusColor = 'bg-blue-600';
            }

            return `
                <div class="p-6 bg-gray-800 rounded-lg shadow-lg flex flex-col justify-between">
                    <div>
                        <h3 class="text-xl font-semibold text-white mb-2">${room.name}</h3>
                        <p class="text-sm text-gray-400 mb-4">Timer: ${formatTime(room.currentTime)} / ${formatTime(room.timerDuration)}</p>
                    </div>
                    <div class="flex items-center justify-between">
                        <span class="text-sm font-medium px-3 py-1 rounded-full ${statusColor}">${statusText}</span>
                        <button data-id="${room._id}" class="btn-view-room px-4 py-2 font-bold text-white bg-blue-600 rounded-md hover:bg-blue-700">
                            View
                        </button>
                    </div>
                </div>
            `;
        }).join('');

        // Add event listeners to new "View" buttons
        document.querySelectorAll('.btn-view-room').forEach(btn => {
            btn.addEventListener('click', () => handleViewRoom(btn.dataset.id));
        });
    }

    function handleViewRoom(roomId) {
        appState.activeRoomId = roomId;
        routeTo('active-room');
        renderActiveRoomView();
    }

    function handleBackToDashboard() {
        appState.activeRoomId = null;
        routeTo('user');
        renderUserDashboard(appState.session.username);
    }

    // --- USER: ACTIVE ROOM VIEW (NEW) ---

    function renderActiveRoomView() {
        const room = appState.rooms.find(r => r._id === appState.activeRoomId);
        const activeRoomPage = pages['active-room'];

        const backButton = `<button id="btn-back-dash" class="absolute top-4 left-4 px-4 py-2 text-sm font-medium text-white bg-gray-600 rounded-md hover:bg-gray-700">&larr; Back to Dashboard</button>`;

        if (!room) {
            activeRoomPage.innerHTML = `<div class="flex items-center justify-center h-full">${backButton}<p class="text-red-400">Error: Room not found.</p></div>`;
            document.getElementById('btn-back-dash')?.addEventListener('click', handleBackToDashboard);
            return;
        }

        // --- Room is found ---

        if (room.isInterrupted) {
            // --- INTERRUPTED (Show Wheel) ---
            activeRoomPage.innerHTML = ''; // Clear page content, modal will overlay
            showPickerWheel(room.tasks, room.selectedTask);

        } else if (room.isTimerRunning) {
            // --- TIMER RUNNING ---
            wheelModal.classList.remove('modal-visible');
            wheelModal.classList.add('modal-hidden');

            activeRoomPage.innerHTML = `
                <div class="flex flex-col items-center justify-center h-full text-center p-4 relative">
                    ${backButton}
                    <h2 class="text-2xl font-semibold text-gray-300 mb-2">${room.name}</h2>
                    <div id="timer-display" class="text-8xl md:text-9xl font-bold text-white mb-4" style="font-variant-numeric: tabular-nums;">
                        ${formatTime(room.currentTime)}
                    </div>
                    <p class="text-xl text-gray-400">Timer is running</p>
                </div>
            `;

        } else {
            // --- TIMER WAITING or FINISHED ---
            wheelModal.classList.remove('modal-visible');
            wheelModal.classList.add('modal-hidden');

            const message = room.currentTime <= 0 && room.timerDuration > 0 ? 'Timer Finished!' : 'Waiting for admin to start the timer...';
            activeRoomPage.innerHTML = `
                <div class="flex flex-col items-center justify-center h-full text-center p-4 relative">
                    ${backButton}
                    <h2 class="text-3xl font-bold text-white mb-4">${room.name}</h2>
                    <div id="timer-display" class="text-8xl md:text-9xl font-bold text-gray-600 mb-4" style="font-variant-numeric: tabular-nums;">
                        ${formatTime(room.currentTime)}
                    </div>
                    <p class="text-2xl text-gray-400">${message}</p>
                </div>
            `;
        }

        // Add back button listener
        document.getElementById('btn-back-dash')?.addEventListener('click', handleBackToDashboard);
    }

    function formatTime(timeInSeconds) {
        const minutes = Math.floor(timeInSeconds / 60);
        const seconds = timeInSeconds % 60;
        return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    }


    // --- USER: PICKER WHEEL (IMPROVED) ---

    function showPickerWheel(tasks, selectedTask) {
        // 1. Build the wheel segments
        wheelEl.innerHTML = ''; // Clear old segments
        const segmentAngle = 360 / tasks.length;
        const gradientColors = [];

        tasks.forEach((task, index) => {
            const color = WHEEL_COLORS[index % WHEEL_COLORS.length];
            const startAngle = segmentAngle * index;
            const endAngle = startAngle + segmentAngle;

            // For conic-gradient background
            gradientColors.push(`${color} ${startAngle}deg ${endAngle}deg`);

            // Create and position text label
            const text = document.createElement('div');
            text.className = 'wheel-segment';
            text.textContent = task;

            const textAngle = startAngle + (segmentAngle / 2); // Angle to center of segment
            const textRadius = 80; // Distance from center

            // Rotate segment to its angle, translate out from center, then rotate text to be upright
            text.style.transform = `rotate(${textAngle}deg) translate(${textRadius}px) rotate(-90deg)`;

            wheelEl.appendChild(text);
        });

        // Set the background gradient
        wheelEl.style.background = `conic-gradient(${gradientColors.join(', ')})`;


        // 2. Show modal
        wheelModal.classList.remove('modal-hidden');
        wheelModal.classList.add('modal-visible');
        wheelTitle.textContent = 'Spinning for a task...';
        taskDoneBtn.classList.add('hidden');
        wheelEl.style.transition = 'none'; // Remove transition for reset
        wheelEl.style.transform = 'rotate(0deg)'; // Reset position

        // 3. Calculate and apply spin
        setTimeout(() => {
            wheelEl.style.transition = 'transform 4s cubic-bezier(0.23, 1, 0.32, 1)'; // Add transition back

            // Pointer is on the right (0 deg), so we spin to the segment's center angle
            const targetAngle = (segmentAngle * selectedTask.index) + (segmentAngle / 2);
            const randomSpins = 5 * 360; // 5 full spins
            const finalRotation = randomSpins - targetAngle; // Spin to land on the pointer

            wheelEl.style.transform = `rotate(${finalRotation}deg)`;
        }, 100); // Short delay to allow browser to apply reset

        // 4. After spin, show result
        setTimeout(() => {
            wheelTitle.textContent = `Your task: ${selectedTask.text}`;
            taskDoneBtn.classList.remove('hidden');
        }, 4100); // 100ms delay + 4000ms animation
    }

    function handleTaskDone() {
        // Find user's room and emit event
        const session = appState.session;
        if (!session) return;

        let myRoom = appState.rooms.find(r => r._id === appState.activeRoomId); // Use activeRoomId
        if (myRoom) {
            appState.socket.emit('user:taskDone', myRoom._id);
        }

        // Hide modal
        wheelModal.classList.remove('modal-visible');
        wheelModal.classList.add('modal-hidden');

        // The server event 'room:update' will re-render the active room view
        // But we can force it just in case
        renderActiveRoomView();
    }

    // --- START THE APP ---
    init();
});

