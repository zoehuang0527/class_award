import { petById, pets } from './pets.js';

const demoKey = 'class-award-demo-v1';
const sdkBase = 'https://www.gstatic.com/firebasejs/13.4.0';

export const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
export const useEmulators = isLocal && new URLSearchParams(location.search).has('emulator');

export function demoStore() {
  const surnames = ['林', '陳', '李', '王', '張', '黃', '吳', '劉', '蔡', '楊'];
  const givenNames = ['晨安', '品妍', '子晴', '宇澄', '宜恩', '樂彤', '柏睿', '沐禾', '思妤', '昱翔'];
  const initialPoints = [8, 15, 24, 32, 13, 27, 4, 21, 16, 36];
  const sample = {
    students: Array.from({ length: 30 }, (_, index) => ({
      id: String(index + 1),
      seat: index + 1,
      name: surnames[index % surnames.length] + givenNames[(index + Math.floor(index / 10)) % givenNames.length],
      points: initialPoints[index % initialPoints.length],
      pet: pets[index % pets.length].id,
      archived: false
    })),
    records: []
  };
  const read = () => JSON.parse(localStorage.getItem(demoKey)) ?? sample;
  let publish;
  function save(data) {
    localStorage.setItem(demoKey, JSON.stringify(data));
    publish();
  }
  return {
    subscribe(onStudents, onHistory) {
      publish = () => {
        const { students, records } = read();
        onStudents(students.filter(student => !student.archived));
        onHistory(records.slice(0, 100));
      };
      const sync = event => {
        if (event.key === demoKey || event.key === null) publish();
      };
      window.addEventListener('storage', sync);
      publish();
      return () => window.removeEventListener('storage', sync);
    },
    async add(name, seat) {
      const data = read();
      save({ ...data, students: [...data.students, { id: crypto.randomUUID(), name, seat, points: 0, archived: false }] });
    },
    async archive(id) {
      const data = read();
      save({ ...data, students: data.students.map(student => student.id === id ? { ...student, archived: true } : student) });
    },
    async setPet(id, petId) {
      const data = read();
      const student = data.students.find(student => student.id === id && !student.archived);
      if (!student) throw new Error('這位學生已移出名單。');
      save({ ...data, students: data.students.map(student => student.id === id ? { ...student, pet: petById(petId).id } : student) });
    },
    async adjust(ids, delta, reason) {
      const data = read();
      const students = ids.map(id => data.students.find(student => student.id === id));
      validateAdjustment(students, delta);
      const record = { delta, reason, students: students.map(studentIdentity), createdAt: Date.now() };
      save({
        students: data.students.map(student => ids.includes(student.id) ? { ...student, points: student.points + delta } : student),
        records: [record, ...data.records]
      });
    }
  };
}

function studentIdentity({ id, name, seat }) {
  return { id, name, seat };
}

function validateAdjustment(students, delta) {
  if (students.some(student => !student || student.archived)) {
    throw new Error('名單已變更，請重新選取學生。');
  }
  if (students.some(student => Math.abs(student.points + delta) > 1000000000)) {
    throw new Error('調整後的點數超出可儲存的範圍。');
  }
}

async function loadConfig() {
  if (useEmulators) {
    return {
      apiKey: 'demo-class-award',
      authDomain: 'demo-class-award.firebaseapp.com',
      projectId: 'demo-class-award',
      appId: '1:123456789:web:123456789'
    };
  }
  const response = await fetch('/__/firebase/init.json', { cache: 'no-store' });
  if (!response.ok) throw new Error('Firebase 專案設定無法載入。');
  const config = await response.json();
  if (!config.projectId || !config.apiKey) throw new Error('Firebase 專案設定不完整。');
  return config;
}

export async function firebaseConnection() {
  const config = await loadConfig();
  const [appSdk, authSdk, dbSdk] = await Promise.all([
    import(sdkBase + '/firebase-app.js'),
    import(sdkBase + '/firebase-auth.js'),
    import(sdkBase + '/firebase-firestore.js')
  ]);
  const app = appSdk.initializeApp(config);
  const auth = authSdk.getAuth(app);
  const db = dbSdk.getFirestore(app);
  if (useEmulators) {
    authSdk.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    dbSdk.connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }
  return {
    login: (email, password) => authSdk.signInWithEmailAndPassword(auth, email, password),
    logout: () => authSdk.signOut(auth),
    onUser: callback => authSdk.onAuthStateChanged(auth, callback),
    classroom: user => cloudStore(db, dbSdk, user.uid)
  };
}

function cloudStore(db, sdk, uid) {
  const students = sdk.collection(db, 'classrooms', uid, 'students');
  const adjustments = sdk.collection(db, 'classrooms', uid, 'adjustments');
  return {
    subscribe(onStudents, onHistory, onError) {
      const stopStudents = sdk.onSnapshot(
        sdk.query(students, sdk.where('archived', '==', false)),
        snapshot => onStudents(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }))),
        onError
      );
      const stopHistory = sdk.onSnapshot(
        sdk.query(adjustments, sdk.orderBy('createdAt', 'desc'), sdk.limit(100)),
        snapshot => onHistory(snapshot.docs.map(doc => {
          const record = doc.data({ serverTimestamps: 'estimate' });
          return { ...record, createdAt: record.createdAt.toMillis() };
        })),
        onError
      );
      return () => {
        stopStudents();
        stopHistory();
      };
    },
    add(name, seat) {
      return sdk.addDoc(students, { name, seat, points: 0, archived: false });
    },
    archive(id) {
      return sdk.updateDoc(sdk.doc(students, id), { archived: true });
    },
    setPet(id, petId) {
      return sdk.updateDoc(sdk.doc(students, id), { pet: petById(petId).id });
    },
    adjust(ids, delta, reason) {
      const studentRefs = ids.map(id => sdk.doc(students, id));
      const adjustment = sdk.doc(adjustments);
      return sdk.runTransaction(db, async transaction => {
        const snapshots = await Promise.all(studentRefs.map(ref => transaction.get(ref)));
        const participants = snapshots.map(snapshot => snapshot.exists()
          ? { id: snapshot.id, ...snapshot.data() }
          : null);
        validateAdjustment(participants, delta);
        studentRefs.forEach((ref, index) => {
          transaction.update(ref, { points: participants[index].points + delta });
        });
        transaction.set(adjustment, {
          reason,
          delta,
          students: participants.map(studentIdentity),
          createdAt: sdk.serverTimestamp()
        });
      });
    }
  };
}
