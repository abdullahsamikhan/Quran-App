export type Cmd = {t:'surah';n:number}|{t:'para';n:number}|{t:'next'|'prev'|'play'|'pause'|'repeat'|'translation'|'resume'};
const ar=(s:string)=>s.replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g,'').replace(/[يىئ]/g,'ی').replace(/ك/g,'ک').replace(/[ةه]/g,'ہ').replace(/[أإآٱ]/g,'ا');
const en=(s:string)=>s.toLowerCase().replace(/^(al|an|ar|as|at|ash|ad|az)[- ]/,'').replace(/ee/g,'i').replace(/aa/g,'a').replace(/oo/g,'u').replace(/[^a-z]/g,'').replace(/h$/,'');
const alias:Record<string,number>={'یسین':36,'یاسین':36,'yasin':36,'yaseen':36,'رحمن':55,'ملک':67,'کہف':18,'بقرہ':2,'baqara':2};
const words=['ایک','دو','تین','چار','پانچ','چھ','سات','آٹھ','نو','دس','گیارہ','بارہ','تیرہ','چودہ','پندرہ','سولہ','سترہ','اٹھارہ','انیس','بیس','اکیس','بائیس','تئیس','چوبیس','پچیس','چھبیس','ستائیس','اٹھائیس','انتیس','تیس'];
const enw='one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty twentyone twentytwo twentythree twentyfour twentyfive twentysix twentyseven twentyeight twentynine thirty'.split(' ');
export function parse(raw:string, surahs:{id:number;name:string;transliteration:string}[]):Cmd|null{
  const s=ar(raw.toLowerCase());
  const d=s.replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).match(/\d+/);
  const has=(r:RegExp)=>r.test(s);
  if(has(/پارہ|para|juz/)){
    const w=s.split(/\s+/).map(x=>enw.indexOf(x.replace('-',''))+1).find(x=>x>0);
    const n=d?+d[0]:w; return n&&n<=30?{t:'para',n}:null;
  }
  if(has(/اگلی|next/)) return {t:'next'};
  if(has(/پچھلی|previous/)) return {t:'prev'};
  if(has(/دوبارہ|repeat|again/)) return {t:'repeat'};
  if(has(/بند|روک|pause|stop/)) return {t:'pause'};
  if(has(/ترجمہ|translation/)) return {t:'translation'};
  if(has(/آخری|continue|left off/)) return {t:'resume'};
  const tokens=s.split(/\s+/);
  for(const [k,n] of Object.entries(alias)) if(tokens.some(x=>x===k||x==='ال'+k)) return {t:'surah',n};
  const latin=en(s.replace(/open|surah|sura|chapter/g,'').trim());
  const arabic=' '+s+' ';
  const hit=surahs.find(x=>{
    const a=ar(x.name); const e=en(x.transliteration);
    return arabic.includes(' '+a+' ')||arabic.includes(' '+a.replace(/^ال/,'')+' ')||(latin.length>1&&latin.endsWith(e));
  });
  if(hit) return {t:'surah',n:hit.id};
  if(d&&has(/سور|sura|chapter/)&&+d[0]>=1&&+d[0]<=114) return {t:'surah',n:+d[0]};
  if(has(/پڑھنا|تلاوت|سناؤ|چلاؤ|play/)) return {t:'play'};
  return null;
}
