// 인터넷 저장(Firebase)과 주고받는 부분. app.js 는 이 파일의 함수만 쓴다
import config from './config.js';
const V='https://www.gstatic.com/firebasejs/12.0.0/';
let A,F,auth,db;
export const ready=!!config;
export async function connect(onUser){
  if(!config)return;
  const [app,a,f]=await Promise.all(['app','auth','firestore'].map(n=>import(V+`firebase-${n}.js`)));
  A=a;F=f;const x=app.initializeApp(config);auth=a.getAuth(x);db=f.getFirestore(x);
  a.onAuthStateChanged(auth,u=>onUser(u&&{uid:u.uid,name:u.displayName||u.email||''}));
}
export const signIn=()=>A.signInWithPopup(auth,new A.GoogleAuthProvider());
export const signOut=()=>A.signOut(auth);
const entry=(u,id)=>F.doc(db,'users',u,'entries',id),photo=(u,id)=>F.doc(db,'users',u,'photos',id);
// base = 이 기기가 마지막으로 본 판. 그 사이 다른 기기가 고쳤으면 덮어쓰지 않고 그 내용을 돌려준다
export const pushEntry=(u,e,base)=>F.runTransaction(db,async t=>{
  const s=await t.get(entry(u,e.id)),r=s.exists()?s.data():null;
  if(r&&r.rev===e.rev)return{};
  if(r&&r.rev!==base){delete r.st;return{conflict:r}}
  t.set(entry(u,e.id),{...e,st:F.serverTimestamp()});return{};
});
export const listen=(u,since,cb,err)=>F.onSnapshot(F.query(F.collection(db,'users',u,'entries'),F.where('st','>',F.Timestamp.fromMillis(since)),F.orderBy('st')),s=>{
  let max=since;
  const list=s.docChanges().filter(c=>c.type!=='removed').map(c=>{const d=c.doc.data();if(d.st)max=Math.max(max,d.st.toMillis());delete d.st;return d});
  if(list.length)cb(list,max)},err);
export const putPhoto=async(u,id,blob)=>F.setDoc(photo(u,id),{type:blob.type,data:F.Bytes.fromUint8Array(new Uint8Array(await blob.arrayBuffer()))});
export const getPhoto=async(u,id)=>{const s=await F.getDocFromServer(photo(u,id));if(!s.exists())return null;const d=s.data();return new Blob([d.data.toUint8Array()],{type:d.type})};
export const delPhoto=(u,id)=>F.deleteDoc(photo(u,id));
