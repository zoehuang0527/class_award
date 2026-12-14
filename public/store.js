import { pets } from './pets.js';
import { adjustmentPayload, changeRoster, classroomSnapshot, defaultGrowth, reverseAdjustment, rosterFromStudents } from './classroom.js';

const demoKey = 'class-award-demo-v1';
const sdkBase = 'https://www.gstatic.com/firebasejs/13.4.0';

export const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
export const centralPortal = Boolean(document.querySelector('script[data-platform="award"]'));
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
  const read = () => {
    const data = JSON.parse(localStorage.getItem(demoKey)) ?? sample;
    if (data.roster) return data;
    return {
      roster: rosterFromStudents(data.students),
      base: data.students.map(student => [student.id, student.points]),
      records: data.records.map((record, index) => ({ ...record, id: 'legacy-' + index })),
      growth: defaultGrowth
    };
  };
  let publish;
  function save(data) {
    localStorage.setItem(demoKey, JSON.stringify(data));
    publish();
  }
  return {
    subscribe(onClassroom) {
      publish = () => {
        const { roster, base, records, growth } = read();
        onClassroom(classroomSnapshot(roster, base, records, growth));
      };
      const sync = event => {
        if (event.key === demoKey || event.key === null) publish();
      };
      window.addEventListener('storage', sync);
      publish();
      return () => window.removeEventListener('storage', sync);
    },
    async changeRoster(changes) {
      const data = read();
      save({ ...data, roster: changeRoster(data.roster, changes) });
    },
    async setGrowth(growth) {
      save({ ...read(), growth });
    },
    async adjust(id, ids, delta, reason) {
      const data = read();
      if (data.records.some(record => record.id === id)) return;
      const record = adjustmentPayload(data.roster, ids, delta, reason);
      save({ ...data, records: [{ ...record, id, createdAt: Date.now() }, ...data.records] });
    },
    async undo(id) {
      const data = read();
      const undoId = 'undo-' + id;
      if (data.records.some(record => record.id === undoId)) return;
      const original = data.records.find(record => record.id === id);
      if (!original) throw new Error('找不到原始紀錄。');
      save({ ...data, records: [{ ...reverseAdjustment(original), id: undoId, createdAt: Date.now() }, ...data.records] });
    }
  };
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
    login: centralPortal ? () => location.replace('/?platform=award')
      : (email, password) => authSdk.signInWithEmailAndPassword(auth, email, password),
    logout: () => authSdk.signOut(auth),
    onUser: callback => authSdk.onAuthStateChanged(auth, callback),
    classroom: user => cloudStore(db, dbSdk, user.uid)
  };
}

function cloudStore(db, sdk, uid) {
  const legacyStudents = sdk.collection(db, 'classrooms', uid, 'students');
  const adjustments = sdk.collection(db, 'classrooms', uid, 'adjustments');
  const rosterRef = sdk.doc(db, 'classrooms', uid, 'settings', 'roster');
  const growthRef = sdk.doc(db, 'classrooms', uid, 'settings', 'growth');
  const directory = sdk.collection(db, 'students');

  async function sharedStudents() {
    const snapshot = await sdk.getDocsFromServer(directory);
    return snapshot.docs.flatMap(doc => {
      const { name, seat } = doc.data();
      const number = Number(seat);
      return typeof name === 'string' && name.trim() && Number.isInteger(number) && number > 0 && number <= 999
        ? [{ id: doc.id, name, seat: number }]
        : [];
    });
  }

  async function changeCloudRoster(changes) {
    const directoryBySeat = centralPortal && changes.some(change => change.action === 'add')
      ? new Map((await sharedStudents()).map(student => [student.seat, student])) : new Map();
    return sdk.runTransaction(db, async transaction => {
      const snapshot = await transaction.get(rosterRef);
      if (!snapshot.exists()) throw new Error('請重新載入班級名單。');
      const resolved = await Promise.all(changes.map(async change => {
        const profile = directoryBySeat.get(change.seat);
        if (change.action !== 'add' || profile?.name !== change.name) return change;
        const current = (await transaction.get(sdk.doc(directory, profile.id))).data();
        if (!current || current.name !== change.name || Number(current.seat) !== change.seat) {
          throw new Error('共用名冊剛有異動，請重新確認姓名與座號。');
        }
        return { ...change, id: profile.id };
      }));
      transaction.set(rosterRef, changeRoster(snapshot.data(), resolved));
    });
  }

  return {
    subscribe(onClassroom, onError) {
      let base, roster, growth, records;
      let stopped = false;
      const unsubscribe = [];
      const publish = () => {
        if (!stopped && base && roster && growth && records) {
          onClassroom(classroomSnapshot(roster, base, records, growth));
        }
      };
      // The old documents are immutable, so initializing roster metadata can safely
      // be retried once or started from several tabs at the same time.
      const initialize = async () => {
        const old = await sdk.getDocsFromServer(legacyStudents);
        if (stopped) return;
        const entries = old.docs.map(doc => ({ ...doc.data(), id: doc.id }));
        base = entries.map(({ id, points }) => [id, points]);
        const currentRoster = await sdk.getDocFromServer(rosterRef);
        if (stopped) return;
        if (!currentRoster.exists()) {
          const shared = centralPortal ? await sharedStudents() : [];
          const occupied = new Set(entries.filter(student => !student.archived).map(student => student.seat));
          const known = new Set(entries.map(student => student.id));
          const start = entries.concat(shared.filter(student => !occupied.has(student.seat) && !known.has(student.id)));
          if (stopped) return;
          await sdk.runTransaction(db, async transaction => {
            const latest = await transaction.get(rosterRef);
            if (!latest.exists()) transaction.set(rosterRef, rosterFromStudents(start));
          });
        }
        if (stopped) return;

        const watch = (query, callback) => unsubscribe.push(sdk.onSnapshot(
          query, { includeMetadataChanges: true }, snapshot => {
            if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) callback(snapshot);
          }, error => { if (!stopped) onError(error); }
        ));
        watch(rosterRef, snapshot => {
          roster = snapshot.data();
          publish();
        });
        watch(growthRef, snapshot => {
          growth = snapshot.data() ?? defaultGrowth;
          publish();
        });
        watch(sdk.query(adjustments, sdk.orderBy('createdAt', 'desc')), snapshot => {
          records = snapshot.docs.map(doc => {
            const record = doc.data();
            return { ...record, id: doc.id, createdAt: record.createdAt.toMillis() };
          });
          publish();
        });
      };
      initialize().catch(error => { if (!stopped) onError(error); });
      return () => {
        stopped = true;
        unsubscribe.forEach(stop => stop());
      };
    },
    changeRoster: changeCloudRoster,
    sharedStudents: centralPortal ? sharedStudents : undefined,
    setGrowth(growth) {
      return sdk.setDoc(growthRef, growth);
    },
    adjust(id, ids, delta, reason) {
      const ref = sdk.doc(adjustments, id);
      return sdk.runTransaction(db, async transaction => {
        if ((await transaction.get(ref)).exists()) return;
        const roster = await transaction.get(rosterRef);
        transaction.set(ref, { ...adjustmentPayload(roster.data(), ids, delta, reason), createdAt: sdk.serverTimestamp() });
      });
    },
    undo(id) {
      const correction = sdk.doc(adjustments, 'undo-' + id);
      return sdk.runTransaction(db, async transaction => {
        if ((await transaction.get(correction)).exists()) return;
        const original = await transaction.get(sdk.doc(adjustments, id));
        if (!original.exists()) throw new Error('找不到原始紀錄。');
        transaction.set(correction, {
          ...reverseAdjustment({ ...original.data(), id }),
          createdAt: sdk.serverTimestamp()
        });
      });
    }
  };
}
