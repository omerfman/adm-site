// admin-scripts/server.js
// Run: node server.js
const express = require('express');
const admin = require('firebase-admin');
const fs = require('fs');
const cors = require('cors');
const bodyParser = require('body-parser');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const minimist = require('minimist');

const argv = minimist(process.argv.slice(2));
const PORT = process.env.PORT || 4000;

if(!fs.existsSync('./serviceAccountKey.json')) {
  console.error('serviceAccountKey.json bulunamadı. Admin script dizinine koyun.');
  process.exit(1);
}

const serviceAccount = JSON.parse(fs.readFileSync('./serviceAccountKey.json','utf8'));

if(!admin.apps.length) {
  admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
}
const db = admin.firestore();

// Express setup
const app = express();
app.use(helmet());
app.use(cors({ origin: true })); // prod: set specific origin(s)
app.use(bodyParser.json({ limit: '10kb' }));

// basic rate limit
const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60
});
app.use(limiter);

// Middleware: verify ID token and attach decoded token to req.auth
async function verifyTokenMiddleware(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const match = authHeader.match(/^Bearer (.*)$/);
    if(!match) return res.status(401).json({ error: 'no_auth_token' });
    const idToken = match[1];
    const decoded = await admin.auth().verifyIdToken(idToken);
    req.auth = decoded; // includes uid, email, role, companyId if set
    next();
  } catch(err) {
    console.error('verifyTokenMiddleware error', err);
    return res.status(401).json({ error: 'token_invalid', message: err.message });
  }
}

/*
  POST /create-user
  body: { companyId, email, password, name, role }
  Auth: Bearer <idToken> of caller.
  Allowed:
    - super_admin can create any user for any company
    - company_admin can create users only for their company (companyId must match)
*/
app.post('/create-user', verifyTokenMiddleware, async (req, res) => {
  try {
    const caller = req.auth; // decoded token
    const { companyId, email, password, name, role } = req.body;
    if(!companyId || !email || !password || !name || !role) {
      return res.status(400).json({ error: 'missing_fields' });
    }

    // permission checks
    if(caller.role === 'super_admin') {
      // allowed
    } else if(caller.role === 'company_admin' && caller.companyId === companyId) {
      // allowed
    } else {
      return res.status(403).json({ error: 'forbidden' });
    }

    // validate role value
    const allowedRoles = ['company_staff', 'company_admin'];
    if(!allowedRoles.includes(role)) return res.status(400).json({ error: 'invalid_role' });

    // create user in Auth
    const userRecord = await admin.auth().createUser({
      email,
      password,
      displayName: name
    });
    const uid = userRecord.uid;

    // set custom claims
    await admin.auth().setCustomUserClaims(uid, { role, companyId });

    // create profile doc
    await db.collection('users').doc(uid).set({
      email, name, role, companyId, createdAt: admin.firestore.FieldValue.serverTimestamp()
    });

    // audit log
    await db.collection('audit_logs').add({
      action: 'create_user',
      performedBy: caller.uid,
      targetUid: uid,
      companyId,
      detail: { email, name, role },
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });

    return res.json({ uid });
  } catch(err) {
    console.error('create-user error', err);
    return res.status(500).json({ error: 'server_error', message: err.message });
  }
});

/*
  POST /create-company
  body: { name, managerEmail, managerPassword, managerName }
  Only super_admin can call this.
  Creates company doc, manager auth user, manager custom claims and users profile.
*/
app.post('/create-company', verifyTokenMiddleware, async (req, res) => {
  try {
    const caller = req.auth;
    if(caller.role !== 'super_admin') return res.status(403).json({ error: 'forbidden' });

    const { name, managerEmail, managerPassword, managerName } = req.body;
    if(!name || !managerEmail || !managerPassword || !managerName) return res.status(400).json({ error: 'missing_fields' });

    // create company doc
    const compRef = await db.collection('companies').add({
      name,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      createdBy: caller.uid
    });
    const companyId = compRef.id;

    // create manager user
    const userRecord = await admin.auth().createUser({
      email: managerEmail,
      password: managerPassword,
      displayName: managerName
    });
    const uid = userRecord.uid;

    // set manager custom claims
    await admin.auth().setCustomUserClaims(uid, { role: 'company_admin', companyId });

    // write users profile
    await db.collection('users').doc(uid).set({
      email: managerEmail,
      name: managerName,
      role: 'company_admin',
      companyId,
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });

    // update company doc with manager
    await compRef.set({ managerUid: uid }, { merge: true });

    // audit log
    await db.collection('audit_logs').add({
      action: 'create_company',
      performedBy: caller.uid,
      companyId,
      detail: { name, managerEmail, managerName },
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });

    return res.json({ companyId, managerUid: uid });
  } catch(err) {
    console.error('create-company error', err);
    return res.status(500).json({ error: 'server_error', message: err.message });
  }
});

// health
app.get('/health', (req,res) => res.json({ ok:true }));

app.listen(PORT, () => {
  console.log(`Admin API listening on http://localhost:${PORT}`);
});
