const express = require('express');
const path = require('path');
const { MongoClient, ObjectId } = require('mongodb'); // Import ObjectId
const bcrypt = require('bcryptjs');

const app = express();
const port = 3000;
const mongoUrl = 'mongodb://localhost:27017'; // Default MongoDB URL
const dbName = 'localTestApp';

let db; // To hold the database connection

// --- Database Connection ---
async function connectToDb() {
    try {
        const client = new MongoClient(mongoUrl);
        await client.connect();
        db = client.db(dbName);
        console.log('Connected to MongoDB.');

        // --- Setup Collections & Admin ---
        // Get collection references
        const users = db.collection('users');
        const tests = db.collection('tests');
        const userTests = db.collection('userTests');

        // Create a unique index on username to prevent duplicates
        await users.createIndex({ username: 1 }, { unique: true });

        // Create default admin user (password: admin)
        const adminPass = bcrypt.hashSync('admin', 10);
        await users.updateOne(
            { username: 'admin' },
            {
                $setOnInsert: {
                    displayName: 'Admin',
                    username: 'admin',
                    password: adminPass,
                    role: 'admin'
                }
            },
            { upsert: true } // Insert if it doesn't exist
        );

        console.log('Database initialized.');

    } catch (err) {
        console.error('Failed to connect to MongoDB', err);
        process.exit(1); // Exit if DB connection fails
    }
}

// Middleware
app.use(express.json());
app.use(express.static(path.join(__dirname))); // Serve static files like index.html

// --- API Endpoints (Rewritten for MongoDB) ---

// --- Auth ---
app.post('/api/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        const user = await db.collection('users').findOne({ username: username });

        if (!user) return res.status(404).json({ message: 'User not found' });

        const isMatch = bcrypt.compareSync(password, user.password);
        if (isMatch) {
            // FIX: Rename _id to id for the client
            const { password, _id, ...rest } = user;
            const userData = { id: _id.toHexString(), ...rest };
            res.json({ message: 'Login successful', user: userData });
        } else {
            res.status(401).json({ message: 'Invalid credentials' });
        }
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

// --- Admin: User Management ---
app.post('/api/users', async (req, res) => {
    try {
        const { displayName, username, password, role } = req.body;
        const hashedPassword = bcrypt.hashSync(password, 10);

        const result = await db.collection('users').insertOne({
            displayName,
            username,
            password: hashedPassword,
            role
        });

        // FIX: Rename _id to id for the client
        const newUser = await db.collection('users').findOne({ _id: result.insertedId });
        const { password: _, _id, ...rest } = newUser; // Exclude password
        const userData = { id: _id.toHexString(), ...rest };
        res.json(userData);
    } catch (err) {
        if (err.code === 11000) { // Duplicate key error
            return res.status(500).json({ message: 'Username probably already taken.' });
        }
        res.status(500).json({ message: 'Server error' });
    }
});

app.get('/api/users', async (req, res) => {
    try {
        // FIX: Rename _id to id for the client
        const users = await db.collection('users').find({}, { projection: { password: 0 } }).toArray();
        const clientUsers = users.map(user => {
            const { _id, ...rest } = user;
            return { id: _id.toHexString(), ...rest };
        });
        res.json(clientUsers);
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

app.delete('/api/users/:id', async (req, res) => {
    try {
        // Convert string ID to MongoDB ObjectId
        const result = await db.collection('users').deleteOne({ _id: new ObjectId(req.params.id) });
        if (result.deletedCount === 0) return res.status(404).json({ message: 'User not found' });
        res.json({ message: 'User deleted' });
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

// --- Admin: Test Management ---
app.post('/api/tests', async (req, res) => {
    try {
        const { title, overallDurationMinutes, interruptIntervalMinutes, interruptOptions, questions, id } = req.body;

        // Note: MongoDB driver doesn't like JSON strings, it wants JS objects.
        // We'll assume the client is sending objects.
        // But the current client *stringifies* them. Let's parse them back.
        const testData = {
            title,
            overallDurationMinutes: parseInt(overallDurationMinutes),
            interruptIntervalMinutes: parseInt(interruptIntervalMinutes),
            interruptOptions, // This is an array
            questions: JSON.parse(questions), // Parse string back to array
        };

        if (id) {
            // Update existing test
            const result = await db.collection('tests').updateOne(
                { _id: new ObjectId(id) },
                { $set: { ...testData, isLaunched: req.body.isLaunched || false } } // Keep launched status if present
            );
            if (result.matchedCount === 0) return res.status(404).json({ message: 'Test not found' });
            res.json({ message: 'Test updated' });
        } else {
            // Create new test
            // FIX: Set default isLaunched to false
            testData.isLaunched = false;
            const result = await db.collection('tests').insertOne(testData);
            res.json({ id: result.insertedId });
        }
    } catch (err) {
        res.status(500).json({ message: 'Server error', error: err.message });
    }
});

app.get('/api/tests', async (req, res) => {
    try {
        const tests = await db.collection('tests').find().toArray();
        // The frontend expects string IDs. MongoDB driver returns ObjectIds.
        // We also need to rename `_id` to `id` for the client.
        const clientTests = tests.map(test => {
            const { _id, ...rest } = test;
            // FIX: Ensure isLaunched is always present
            if (rest.isLaunched === undefined) {
                rest.isLaunched = false;
            }
            return { id: _id.toHexString(), ...rest };
        });
        res.json(clientTests);
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

app.delete('/api/tests/:id', async (req, res) => {
    try {
        const result = await db.collection('tests').deleteOne({ _id: new ObjectId(req.params.id) });
        if (result.deletedCount === 0) return res.status(404).json({ message: 'Test not found' });
        res.json({ message: 'Test deleted' });
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

// --- Admin: Test Assignment ---
app.post('/api/assign', async (req, res) => {
    try {
        const { testId, userIds } = req.body;

        const assignments = userIds.map(userId => ({
            userId: new ObjectId(userId), // Store as ObjectId
            testId: new ObjectId(testId), // Store as ObjectId
            status: 'pending',
            score: null,
            answers: '[]',
            startTime: null,
            completedAt: null
        }));

        await db.collection('userTests').insertMany(assignments);
        res.json({ message: 'Test assigned successfully' });
    } catch (err) {
        res.status(500).json({ message: 'Error assigning to some users.' });
    }
});

app.get('/api/assignments', async (req, res) => {
    try {
        // This is a complex query, we need to join collections
        const assignments = await db.collection('userTests').aggregate([
            {
                $lookup: {
                    from: 'users',
                    localField: 'userId',
                    foreignField: '_id',
                    as: 'user'
                }
            },
            {
                $lookup: {
                    from: 'tests',
                    localField: 'testId',
                    foreignField: '_id',
                    as: 'test'
                }
            },
            { $unwind: '$user' },
            { $unwind: '$test' },
            {
                $project: {
                    id: '$_id',
                    status: 1,
                    score: 1,
                    userName: '$user.displayName',
                    testTitle: '$test.title'
                }
            }
        ]).toArray();

        res.json(assignments);
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

// --- User: Get Dashboard ---
app.get('/api/user/:userId/tests', async (req, res) => {
    try {
        // FIX: Use req.params.userId directly, as it's now the correct string ID
        const userObjectId = new ObjectId(req.params.userId);

        const tests = await db.collection('userTests').aggregate([
            { $match: { userId: userObjectId } },
            {
                $lookup: {
                    from: 'tests',
                    localField: 'testId',
                    foreignField: '_id',
                    as: 'testDetails'
                }
            },
            { $unwind: '$testDetails' },
            {
                $project: {
                    id: '$_id', // This is the userTest ID
                    status: 1,
                    score: 1,
                    testId: '$testDetails._id',
                    title: '$testDetails.title',
                    overallDurationMinutes: '$testDetails.overallDurationMinutes',
                    questions: '$testDetails.questions', // Send questions
                    // FIX: Ensure isLaunched is passed
                    isLaunched: { $ifNull: ["$testDetails.isLaunched", false] }
                }
            }
        ]).toArray();

        // Convert ObjectIds to strings for the client
        const clientTests = tests.map(test => ({
            ...test,
            id: test.id.toHexString(),
            testId: test.testId.toHexString()
        }));

        res.json(clientTests);
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

// --- User: Start Test ---
app.get('/api/test/:userTestId', async (req, res) => {
    try {
        const userTestObjectId = new ObjectId(req.params.userTestId);

        const data = await db.collection('userTests').findOne({ _id: userTestObjectId });
        if (!data) return res.status(404).json({ message: 'Test not found' });

        const test = await db.collection('tests').findOne({ _id: data.testId });
        if (!test) return res.status(404).json({ message: 'Test details not found' });

        const userTest = { ...data, id: data._id.toHexString(), answers: data.answers || '[]' };

        // Mark test as started
        const startTime = data.startTime || Date.now();
        if (data.status === 'pending') {
            await db.collection('userTests').updateOne(
                { _id: userTestObjectId },
                { $set: { status: 'started', startTime: startTime } }
            );
            userTest.status = 'started';
            userTest.startTime = startTime;
        }

        const { _id, ...testDetails } = test;
        // The client expects `id` to be the testId, but we are passing userTestId in the URL.
        // The client needs both. The `startTest` handler expects `data.userTest` and `data.test`.

        res.json({
            userTest: { ...userTest, _id: undefined }, // clean up
            test: { ...testDetails, id: test._id.toHexString(), _id: undefined }
        });

    } catch (err) {
        res.status(500).json({ message: 'Server error', error: err.message });
    }
});

// --- User: Save Answers (In-Progress) ---
app.put('/api/test/:userTestId/answers', async (req, res) => {
    try {
        const { userTestId } = req.params;
        const { answers } = req.body; // answers is a JSON string

        await db.collection('userTests').updateOne(
            { _id: new ObjectId(userTestId) },
            { $set: { answers: answers } }
        );
        res.json({ message: 'Answers saved' });
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

// --- User: Submit Test (Server-Side Scoring) ---
app.post('/api/test/:userTestId/submit', async (req, res) => {
    try {
        const userTestObjectId = new ObjectId(req.params.userTestId);

        // 1. Get the user's answers and the correct test questions
        const userTest = await db.collection('userTests').findOne({ _id: userTestObjectId });
        if (!userTest) return res.status(404).json({ message: 'Test not found' });

        const test = await db.collection('tests').findOne({ _id: userTest.testId });
        if (!test) return res.status(404).json({ message: 'Test details not found' });

        const userAnswers = JSON.parse(userTest.answers || '[]'); // [{ qIndex, selected }]
        const questions = test.questions; // This is already an array

        // 2. Score the test
        let totalScore = 0;
        questions.forEach((q, index) => {
            const userAnswer = userAnswers.find(a => a.qIndex === index);
            if (userAnswer && userAnswer.selected === q.ans) {
                totalScore += (parseInt(q.marks) || 1);
            }
        });

        // 3. Save the score and mark as completed
        const completedAt = Date.now();
        await db.collection('userTests').updateOne(
            { _id: userTestObjectId },
            { $set: { status: 'completed', score: totalScore, completedAt: completedAt } }
        );
        res.json({ message: 'Test submitted successfully', score: totalScore });

    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

// --- Admin/User: Leaderboard ---
app.get('/api/leaderboard/:testId', async (req, res) => {
    try {
        const testObjectId = new ObjectId(req.params.testId);

        const results = await db.collection('userTests').aggregate([
            { $match: { testId: testObjectId, status: 'completed' } },
            { $sort: { score: -1 } },
            {
                $lookup: {
                    from: 'users',
                    localField: 'userId',
                    foreignField: '_id',
                    as: 'user'
                }
            },
            { $unwind: '$user' },
            {
                $project: {
                    score: 1,
                    userName: '$user.displayName'
                }
            }
        ]).toArray();

        res.json(results);
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

app.post('/api/leaderboard/:testId/launch', async (req, res) => {
    try {
        const testObjectId = new ObjectId(req.params.testId);
        await db.collection('tests').updateOne(
            { _id: testObjectId },
            { $set: { isLaunched: true } }
        );
        res.json({ message: 'Leaderboard launched' });
    } catch (err) {
        // FIX: Changed 5m00 to 500
        res.status(500).json({ message: 'Server error' });
    }
});


// --- Serve Frontend ---
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// --- Start Server ---
async function startServer() {
    await connectToDb(); // Wait for DB to connect
    app.listen(port, '0.0.0.0', () => {
        console.log(`Server running at http://0.0.0.0:${port}`);
        console.log('Open this on any computer on the network.');
    });
}

startServer();




