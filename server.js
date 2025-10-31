const express = require('express');
const { MongoClient, ObjectId } = require('mongodb');
const bcrypt = require('bcryptjs');
const path = require('path');
const cors = require('cors');

const app = express();
const port = 3000;
const mongoUrl = 'mongodb://localhost:27017';
const dbName = 'testAppDb';

app.use(cors());
app.use(express.json());
// UPDATED: Serve static files from 'public' directory
app.use(express.static(path.join(__dirname, 'public')));

let db;

// --- Database Connection ---
async function connectToDb() {
    try {
        const client = new MongoClient(mongoUrl, { useUnifiedTopology: true });
        await client.connect();
        console.log('Connected to MongoDB.');
        db = client.db(dbName);

        // Create collections and indexes if they don't exist
        await db.collection('users').createIndex({ username: 1 }, { unique: true });
        await db.collection('tests').createIndex({ title: 1 });
        await db.collection('userTests').createIndex({ userId: 1, testId: 1 });
        console.log('Database initialized.');

        // Seed admin user if not exists
        const adminUser = await db.collection('users').findOne({ username: 'admin' });
        if (!adminUser) {
            const salt = await bcrypt.genSalt(10);
            const hashedPassword = await bcrypt.hash('admin', salt);
            await db.collection('users').insertOne({
                username: 'admin',
                password: hashedPassword,
                displayName: 'Admin',
                role: 'admin'
            });
            console.log('Admin user created.');
        }
    } catch (err) {
        console.error('Failed to connect to MongoDB', err);
        process.exit(1);
    }
}

// --- API Endpoints ---

// 1. Auth
app.post('/api/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        const user = await db.collection('users').findOne({ username });

        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return res.status(400).json({ message: 'Invalid credentials' });
        }

        res.json({
            user: {
                id: user._id.toString(), // FIX: Send 'id'
                username: user.username,
                displayName: user.displayName,
                role: user.role
            }
        });
    } catch (e) {
        res.status(500).json({ message: e.message });
    }
});

// 2. User Management (Admin)
app.post('/api/users', async (req, res) => {
    try {
        const { displayName, username, password, role } = req.body;
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        const newUser = await db.collection('users').insertOne({
            displayName,
            username,
            password: hashedPassword,
            role
        });
        res.status(201).json({ id: newUser.insertedId });
    } catch (e) {
        res.status(500).json({ message: e.message });
    }
});

app.get('/api/users', async (req, res) => {
    try {
        const users = await db.collection('users').find({}, { projection: { password: 0 } }).toArray();
        // FIX: Map _id to id
        res.json(users.map(u => ({ ...u, id: u._id.toString() })));
    } catch (e) {
        res.status(500).json({ message: e.message });
    }
});

app.delete('/api/users/:id', async (req, res) => {
    try {
        await db.collection('users').deleteOne({ _id: new ObjectId(req.params.id) });
        res.status(204).send();
    } catch (e) {
        res.status(500).json({ message: e.message });
    }
});

// 3. Test Management (Admin)
app.post('/api/tests', async (req, res) => {
    try {
        const { id, title, overallDurationMinutes, interruptIntervalMinutes, interruptOptions, questions } = req.body;

        const testData = {
            title,
            overallDurationMinutes,
            interruptIntervalMinutes,
            interruptOptions,
            questions: JSON.parse(questions), // Questions are sent as string
            isLaunched: false
        };

        if (id) { // Update existing test
            await db.collection('tests').updateOne({ _id: new ObjectId(id) }, { $set: testData });
            res.status(200).json({ id });
        } else { // Create new test
            const newTest = await db.collection('tests').insertOne(testData);
            res.status(201).json({ id: newTest.insertedId });
        }
    } catch (e) {
        res.status(500).json({ message: e.message });
    }
});

app.get('/api/tests', async (req, res) => {
    try {
        const tests = await db.collection('tests').find({}).toArray();
        // FIX: Map _id to id and ensure isLaunched exists
        res.json(tests.map(t => ({
            ...t,
            id: t._id.toString(),
            isLaunched: t.isLaunched || false
        })));
    } catch (e) {
        res.status(500).json({ message: e.message });
    }
});

app.delete('/api/tests/:id', async (req, res) => {
    try {
        await db.collection('tests').deleteOne({ _id: new ObjectId(req.params.id) });
        // Also delete associated user tests
        await db.collection('userTests').deleteMany({ testId: req.params.id });
        res.status(204).send();
    } catch (e) {
        res.status(500).json({ message: e.message });
    }
});

// 4. Test Assignment (Admin)
app.post('/api/assign', async (req, res) => {
    try {
        const { testId, userIds } = req.body;
        const test = await db.collection('tests').findOne({ _id: new ObjectId(testId) });
        const users = await db.collection('users').find({ _id: { $in: userIds.map(id => new ObjectId(id)) } }).toArray();

        const assignments = users.map(user => ({
            userId: user._id.toString(),
            userName: user.displayName,
            testId: test._id.toString(),
            testTitle: test.title,
            status: 'pending', // pending, started, completed
            score: 0,
            answers: '[]',
            startTime: null
        }));

        await db.collection('userTests').insertMany(assignments);
        res.status(201).json({ message: 'Tests assigned' });
    } catch (e) {
        res.status(500).json({ message: e.message });
    }
});

app.get('/api/assignments', async (req, res) => {
    try {
        const assignments = await db.collection('userTests').find({}).toArray();
        res.json(assignments);
    } catch (e) {
        res.status(500).json({ message: e.message });
    }
});

// 5. User Test Taking
app.get('/api/user/:userId/tests', async (req, res) => {
    try {
        const userTests = await db.collection('userTests').find({ userId: req.params.userId }).toArray();
        if (!userTests.length) {
            return res.json([]);
        }

        const testIds = userTests.map(ut => new ObjectId(ut.testId));
        const tests = await db.collection('tests').find({ _id: { $in: testIds } }).toArray();

        const fullUserTests = userTests.map(ut => {
            const test = tests.find(t => t._id.toString() === ut.testId);
            // If test was deleted, test might be undefined
            if (!test) return null;

            // *** THIS IS THE FIX for 'undefined' names ***
            return {
                ...ut,
                id: ut._id.toString(), // The userTest ID
                title: test.title, // <-- THIS FIXES "undefined"
                questions: test.questions,
                overallDurationMinutes: test.overallDurationMinutes,
                interruptIntervalMinutes: test.interruptIntervalMinutes,
                isLaunched: test.isLaunched || false // Fallback
            };
        });

        // Filter out any null tests (if test was deleted but assignment remains)
        res.json(fullUserTests.filter(t => t));
    } catch (e) {
        res.status(500).json({ message: e.message });
    }
});

app.get('/api/test/:userTestId', async (req, res) => {
    try {
        const userTest = await db.collection('userTests').findOne({ _id: new ObjectId(req.params.userTestId) });
        if (!userTest) return res.status(404).json({ message: 'Test not found' });

        const test = await db.collection('tests').findOne({ _id: new ObjectId(userTest.testId) });
        if (!test) return res.status(404).json({ message: 'Original test not found' });

        // Start test if it's the first time
        if (userTest.status === 'pending') {
            userTest.status = 'started';
            userTest.startTime = Date.now();
            await db.collection('userTests').updateOne(
                { _id: new ObjectId(req.params.userTestId) },
                { $set: { status: 'started', startTime: userTest.startTime } }
            );
        }

        res.json({
            userTest: { ...userTest, id: userTest._id.toString() },
            test: { ...test, id: test._id.toString() }
        });
    } catch (e) {
        res.status(500).json({ message: e.message });
    }
});

app.put('/api/test/:userTestId/answers', async (req, res) => {
    try {
        await db.collection('userTests').updateOne(
            { _id: new ObjectId(req.params.userTestId) },
            { $set: { answers: req.body.answers } }
        );
        res.status(204).send();
    } catch (e) {
        res.status(500).json({ message: e.message });
    }
});

app.post('/api/test/:userTestId/submit', async (req, res) => {
    try {
        const userTest = await db.collection('userTests').findOne({ _id: new ObjectId(req.params.userTestId) });
        if (!userTest) return res.status(404).json({ message: 'User test not found' });

        const test = await db.collection('tests').findOne({ _id: new ObjectId(userTest.testId) });
        if (!test) return res.status(404).json({ message: 'Original test not found' });

        const userAnswers = JSON.parse(userTest.answers);
        let score = 0;

        test.questions.forEach((q, index) => {
            const userAnswer = userAnswers.find(a => a.qIndex === index);
            if (userAnswer && userAnswer.selected === q.ans) {
                score += q.marks || 1;
            }
        });

        await db.collection('userTests').updateOne(
            { _id: new ObjectId(req.params.userTestId) },
            { $set: { status: 'completed', score: score } }
        );

        res.json({ score });
    } catch (e) {
        res.status(500).json({ message: e.message });
    }
});

// 6. Leaderboard
app.get('/api/leaderboard/:testId', async (req, res) => {
    try {
        const results = await db.collection('userTests')
            .find({ testId: req.params.testId, status: 'completed' })
            .sort({ score: -1 })
            .toArray();
        res.json(results);
    } catch (e) {
        res.status(500).json({ message: e.message });
    }
});

app.post('/api/leaderboard/:testId/launch', async (req, res) => {
    try {
        await db.collection('tests').updateOne(
            { _id: new ObjectId(req.params.testId) },
            { $set: { isLaunched: true } }
        );
        res.status(204).send();
    } catch (e) {
        res.status(500).json({ message: e.message });
    }
});


// --- Serve Frontend ---
// Fallback to index.html for any route not matched by API
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// --- Start Server ---
connectToDb().then(() => {
    app.listen(port, '0.0.0.0', () => {
        console.log(`Server running at http://0.0.0.0:${port}`);
        console.log('Open this on any computer on the network.');
    });
});

