// Copies Quran text + Urdu translation (never edited) and validates counts.
const fs=require('fs');
const q=require('../node_modules/quran-json/dist/quran_ur.json');
const E=require('../node_modules/quran-json/dist/quran_en.json');
const C=[7,286,200,176,120,165,206,75,129,109,123,111,43,52,99,128,111,110,98,135,112,78,118,64,77,227,93,88,69,60,34,30,73,54,45,83,182,88,75,85,54,53,89,59,37,35,38,29,18,45,60,49,62,55,78,96,29,22,24,13,14,11,11,18,12,12,30,52,52,44,28,28,20,56,40,31,50,40,46,42,29,19,36,25,22,17,19,26,30,20,15,21,11,8,8,19,5,8,8,11,11,8,3,9,5,4,7,3,6,3,5,4,5,6];
if(q.length!==114) throw Error('Surah count '+q.length);
q.forEach((s,i)=>{
  if(s.id!==i+1||s.verses.length!==C[i]||s.verses.some((v,j)=>v.id!==j+1||!v.text||!v.translation)) throw Error('Bad surah '+(i+1));
});
q.forEach((s,i)=>s.verses.forEach((v,j)=>{v.en=E[i].verses[j].translation;if(!v.en)throw Error('No English '+s.id+':'+v.id)}));
fs.writeFileSync('assets/quran.json',JSON.stringify(q));
console.log('OK: 114 surahs,',C.reduce((a,b)=>a+b),'ayahs');
