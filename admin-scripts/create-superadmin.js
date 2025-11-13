// admin-scripts/create-superadmin.js (CommonJS - run with: node create-superadmin.js --email ... --password ...)
const admin = require('firebase-admin');
const fs = require('fs');
const argv = require('minimist')(process.argv.slice(2));

if(!fs.existsSync('./serviceAccountKey.json')) {
  console.error('serviceAccountKey.json bulunamadı. Firebase Console -> Service accounts -> Generate new private key indir ve bu klasöre koy.');
  process.exit(1);
}

const serviceAccount = JSON.parse(fs.readFileSync('./serviceAccountKey.json','utf8'));

if(!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount)
  });
}

const db = admin.firestore();

async function createSuper(email, password, name) {
  try {
    // create auth user
    const userRecord = await admin.auth().createUser({
      email: email,
      password: password,
      displayName: name
    });
    const uid = userRecord.uid;
    console.log('Kullanıcı oluşturuldu, uid =', uid);

    // set custom claim
    await admin.auth().setCustomUserClaims(uid, { role: 'super_admin' });
    console.log('Custom claim atandı: role=super_admin');

    // write profile document
    await db.collection('users').doc(uid).set({
      email: email,
      name: name,
      role: 'super_admin',
      companyId: null,
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });

    console.log('Süper admin profili firestore\'a yazıldı.');
    console.log('Tamamlandı. Süper admin UID:', uid);
  } catch(err) {
    console.error('Hata oluştu:', err);
    process.exit(1);
  }
}

// CLI args
const email = argv.email || argv.e;
const password = argv.password || argv.p;
const name = argv.name || argv.n || 'Super Admin';

if(!email || !password) {
  console.log('Kullanım: node create-superadmin.js --email admstudio@adm.test --password "Omer.1998" --name "Ömer Faruk ADAM"');
  process.exit(0);
}

createSuper(email, password, name).then(()=>process.exit(0));
