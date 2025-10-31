const express = require('express');
const http = require('http');
const mongoose = require('mongoose');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const MONGO_URI = 'mongodb://localhost:27017/syncedTimerApp';

// --- Global variable to hold server-side timers ---
const activeTimers = new Map();

// --- Middleware ---
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// --- MongoDB Connection ---
mongoose.connect(MONGO_URI)
    .then(() => console.log('MongoDB connected successfully.'))
    .catch(err => console.error('MongoDB connection error:', err));

// --- Mongoose Schemas ---
const userSchema = new mongoose.Schema({
    name: { type: String, required: true },
    username: { type: String, required: true, unique: true },
    password: { type: String, required: true }
});

const roomSchema = new mongoose.Schema({
    name: { type: String, required: true },
    timerDuration: { type: Number, required: true },
    tasks: [String],
    assignedUsers: [String], // Array of usernames
    // State properties
    isTimerRunning: { type: Boolean, default: false },
    currentTime: { type: Number },
    isInterrupted: { type: Boolean, default: false },
    selectedTask: {
        index: Number,
        text: String
    }
});

// Set default currentTime before saving
roomSchema.pre('save', function (next) {
    if (this.isNew || !this.currentTime) {
        this.currentTime = this.timerDuration;
    }
    next();
});

const User = mongoose.model('User', userSchema);
const Room = mongoose.model('Room', roomSchema);

// --- Helper Function to create default admin ---
async function createAdmin() {
    try {
        const admin = await User.findOne({ username: 'admin' });
        if (!admin) {
            const newAdmin = new User({ name: 'Admin', username: 'admin', password: 'admin' });
            await newAdmin.save();
            console.log('Admin user created.');
        }
    } catch (err) {
        console.error('Error creating admin:', err);
    }
}
createAdmin();

// --- REST API Routes ---

// Login
app.post('/api/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        const user = await User.findOne({ username, password });
        if (user) {
            res.json({ success: true, user: { username: user.username, name: user.name } });
        } else {
            res.status(401).json({ success: false, message: 'Invalid credentials' });
        }
    } catch (err) {
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

// Create User (Admin)
app.post('/api/users', async (req, res) => {
    try {
        const { name, username, password } = req.body;
        const existingUser = await User.findOne({ username });
        if (existingUser) {
            return res.status(400).json({ success: false, message: 'Username already exists' });
        }
        const user = new User({ name, username, password });
        await user.save();
        res.status(201).json({ success: true, user });
    } catch (err) {
        res.status(500).json({ success: false, message: 'Server error', error: err.message });
    }
});

// Get all non-admin users (Admin)
app.get('/api/users', async (req, res) => {
    try {
        const users = await User.find({ username: { $ne: 'admin' } });
        res.json({ success: true, users });
    } catch (err) {
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

// Create Room (Admin)
app.post('/api/rooms', async (req, res) => {
    try {
        const { name, timerDuration, tasks, assignedUsers } = req.body;
        const room = new Room({
            name,
            timerDuration,
            tasks,
            assignedUsers,
            currentTime: timerDuration // Initialize currentTime
        });
        await room.save();

        // Notify all clients that a new room is available
        io.emit('rooms:updated');
        res.status(201).json({ success: true, room });
    } catch (err) {
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

// Get all rooms
app.get('/api/rooms', async (req, res) => {
    try {
        const rooms = await Room.find();
        res.json({ success: true, rooms });
    } catch (err) {
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

// Delete Room (Admin)
app.delete('/api/rooms/:id', async (req, res) => {
    try {
        await Room.findByIdAndDelete(req.params.id);

        // Notify all clients
        io.emit('rooms:updated');
        res.json({ success: true, message: 'Room deleted' });
    } catch (err) {
        res.status(500).json({ success: false, message: 'Server error' });
    }
});


// --- Server-side Timer Logic ---
function startServerTimer(room) {
    if (activeTimers.has(room._id.toString())) {
        return; // Timer already running
    }

    const timer = setInterval(async () => {
        try {
            // Find the room in DB
            const currentRoom = await Room.findById(room._id);

            if (!currentRoom || !currentRoom.isTimerRunning || currentRoom.isInterrupted || currentRoom.currentTime <= 0) {
                clearInterval(timer);
                activeTimers.delete(room._id.toString());

                if (currentRoom && currentRoom.currentTime <= 0) {
                    currentRoom.isTimerRunning = false;
                    await currentRoom.save();
                    // Emit final update
                    io.emit('room:update', currentRoom);
                }
                return;
            }

            // Decrement time
            currentRoom.currentTime -= 1;
            await currentRoom.save();

            // Emit update to all clients
            io.emit('room:update', currentRoom);

        } catch (err) {
            console.error('Error in timer interval:', err);
            clearInterval(timer);
            activeTimers.delete(room._id.toString());
        }
    }, 1000);

    activeTimers.set(room._id.toString(), timer);
}

// --- Socket.io Real-time Logic ---
io.on('connection', (socket) => {
    console.log('A user connected:', socket.id);

    socket.on('disconnect', () => {
        console.log('User disconnected:', socket.id);
    });

    // Admin starts a timer
    socket.on('admin:startTimer', async (roomId) => {
        try {
            const room = await Room.findById(roomId);
            if (room && !room.isTimerRunning) {
                room.isTimerRunning = true;
                room.isInterrupted = false;
                room.currentTime = room.timerDuration;
                await room.save();

                // Emit the update to ALL clients
                io.emit('room:update', room);

                // Start the server-side interval
                startServerTimer(room);
            }
        } catch (err) {
            console.error('Error starting timer:', err);
        }
    });

    // Admin interrupts a timer
    socket.on('admin:interrupt', async (roomId) => {
        try {
            const room = await Room.findById(roomId);
            if (room && room.isTimerRunning && !room.isInterrupted) {
                // Pre-select a random task
                const taskIndex = Math.floor(Math.random() * room.tasks.length);
                room.isInterrupted = true;
                room.selectedTask = {
                    index: taskIndex,
                    text: room.tasks[taskIndex]
                };
                await room.save();

                // Emit the update to ALL clients
                io.emit('room:update', room);
            }
        } catch (err) {
            console.error('Error interrupting timer:', err);
        }
    });

    // Admin resets a timer
    socket.on('admin:resetTimer', async (roomId) => {
        try {
            const room = await Room.findById(roomId);
            if (room) {
                room.isTimerRunning = false;
                room.isInterrupted = false;
                room.currentTime = room.timerDuration;
                room.selectedTask = null;
                await room.save();

                // Stop any active server timer for this room
                const timer = activeTimers.get(room._id.toString());
                if (timer) {
                    clearInterval(timer);
                    activeTimers.delete(room._id.toString());
                }

                // Emit the update to ALL clients
                io.emit('room:update', room);
            }
        } catch (err) {
            console.error('Error resetting timer:', err);
        }
    });

    // User finishes a task
    socket.on('user:taskDone', async (roomId) => {
        try {
            const room = await Room.findById(roomId);
            if (room && room.isInterrupted) {
                room.isInterrupted = false;
                room.selectedTask = null;
                await room.save();

                // Emit the update to ALL clients
                io.emit('room:update', room);

                // Restart server timer if it was running
                if (room.isTimerRunning) {
                    startServerTimer(room);
                }
            }
        } catch (err) {
            console.error('Error on task done:', err);
        }
    });

});

// --- Serve Frontend ---
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// --- Start Server ---
server.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});

