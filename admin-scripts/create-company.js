// admin-scripts/create-company.js
const admin = require('firebase-admin');
const fs = require('fs');
const argv = require('minimist')(process.argv.slice(2));

if(!fs.existsSync('./serviceAccountKey.json')) {
  console.error("serviceAccountKey.json bulunamadı. Firebase Console > Project Settings > Service accounts > Generate new private key indir ve bu klasöre koy.");
  process.exit(1);
}

admin.initializeApp({
  credential: admin.credential.cert(require('./serviceAccountKey.json'))
});

const db = admin.firestore();

async function createCompanyWithManager(companyName, managerEmail, managerPassword, managerName) {
  // 1) create company doc
  const compRef = await db.collection('companies').add({
    name: companyName,
    createdAt: admin.firestore.FieldValue.serverTimestamp()
  });
  const companyId = compRef.id;
  console.log('Company doc created:', companyId);

  // 2) create auth user
  const userRecord = await admin.auth().createUser({
    email: managerEmail,
    password: managerPassword,
    displayName: managerName
  });
  const uid = userRecord.uid;
  console.log('Auth user created:', uid);

  // 3) set custom claim with role and companyId
  await admin.auth().setCustomUserClaims(uid, { role: 'company_admin', companyId });
  console.log('Custom claims set for uid');

  // 4) write users profile doc
  await db.collection('users').doc(uid).set({
    email: managerEmail,
    name: managerName,
    role: 'company_admin',
    companyId,
    createdAt: admin.firestore.FieldValue.serverTimestamp()
  });
  console.log('Profile doc written');

  // 5) update companies doc with manager uid
  await db.collection('companies').doc(companyId).set({ managerUid: uid }, { merge: true });
  console.log('Company updated with manager uid');

  console.log('Done. CompanyId:', companyId, 'Manager UID:', uid);
  return { companyId, uid };
}

// CLI handling
const name = argv.name || argv.n;
const email = argv.email || argv.e;
const pass = argv.password || argv.p;
const mgrName = argv.mgrName || argv.m;

if(!name || !email || !pass) {
  console.log('Usage: node create-company.js --name "Company Name" --email manager@x.com --password "Pass123!" --mgrName "Manager Name"');
  process.exit(0);
}

createCompanyWithManager(name, email, pass, mgrName || 'Manager').catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
