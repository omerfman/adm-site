// admin-scripts/create-user.js
const admin = require('firebase-admin');
const fs = require('fs');
const argv = require('minimist')(process.argv.slice(2));

if(!fs.existsSync('./serviceAccountKey.json')) {
  console.error("serviceAccountKey.json bulunamadı.");
  process.exit(1);
}

admin.initializeApp({
  credential: admin.credential.cert(require('./serviceAccountKey.json'))
});
const db = admin.firestore();

async function createUser(companyId, email, password, name, role='company_staff') {
  const userRecord = await admin.auth().createUser({ email, password, displayName: name });
  const uid = userRecord.uid;

  // set custom claim
  await admin.auth().setCustomUserClaims(uid, { role, companyId });

  // write profile
  await db.collection('users').doc(uid).set({
    email, name, role, companyId, createdAt: admin.firestore.FieldValue.serverTimestamp()
  });

  console.log('Created user', uid);
  return uid;
}

const companyId = argv.companyId || argv.c;
const email = argv.email || argv.e;
const pass = argv.password || argv.p;
const name = argv.name || argv.n;
const role = argv.role || argv.r;

if(!companyId || !email || !pass || !name) {
  console.log('Usage: node create-user.js --companyId <id> --email user@x.com --password Pass123 --name "User Name" --role company_staff');
  process.exit(0);
}

createUser(companyId, email, pass, name, role).catch(err => { console.error(err); process.exit(1); });
