const MAX_ARCHIVE = 50 * 1024 * 1024;
const MAX_TEX = 1024 * 1024;
const utf8 = new TextDecoder();

export function overleafProjectUrl(input) {
  try {
    const u = new URL(input.trim());
    if (u.protocol !== 'https:' || !['overleaf.com','www.overleaf.com'].includes(u.hostname) ||
        u.port || u.username || u.password) return '';
    const match = /^\/(project|read|join)\/([A-Za-z0-9_-]+)(?:\/share)?\/?$/.exec(u.pathname);
    if (!match) return '';
    return 'https://www.overleaf.com/' + match[1] + '/' + match[2];
  } catch {
    return '';
  }
}

function withoutComments(text) {
  return text.replace(/(\\.)|%[^\r\n]*/g, (_, escaped) => escaped || '');
}

function argumentsOf(text, name) {
  const command = new RegExp('\\\\' + name + '\\s*(?:\\[[^\\]]*\\]\\s*)?\\{','g');
  const values = [];
  for (const match of text.matchAll(command)) {
    const start = match.index + match[0].length;
    let depth = 1;
    for (let i = start; i < text.length; i++) {
      if (text[i] === '\\') { i++; continue; }
      if (text[i] === '{') depth++;
      if (text[i] === '}' && --depth === 0) {
        values.push(text.slice(start,i));
        break;
      }
    }
  }
  return values;
}

function readable(text = '') {
  return text.replace(/\\(?:thanks|footnote|label|cite\w*)\s*\{[^{}]*\}/g,'')
    .replace(/\s*\\(?:and|AND)\b\s*/g,', ')
    .replace(/\\\\/g,' ')
    .replace(/\\([%&#_$])/g,'$1')
    .replace(/\\[A-Za-z]+\*?/g,'')
    .replace(/[{}]/g,'')
    .replace(/~/g,' ')
    .replace(/\s+/g,' ')
    .trim();
}

export function extractTexMetadata(input) {
  const text = withoutComments(input);
  const abstract = /\\begin\s*\{abstract\}([\s\S]*?)\\end\s*\{abstract\}/.exec(text)?.[1] ?? argumentsOf(text,'abstract')[0];
  return {
    title:readable(argumentsOf(text,'title')[0]).slice(0,180),
    authors:argumentsOf(text,'author').map(readable).filter(Boolean).join(', ').slice(0,2000),
    description:readable(abstract).slice(0,12000),
  };
}

function archiveEntries(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const u16 = offset => view.getUint16(offset,true);
  const u32 = offset => view.getUint32(offset,true);
  const invalid = () => new Error('This ZIP could not be read. Try downloading it again or select the main .tex file.');
  let end = view.byteLength - 22;
  const first = Math.max(0,end-65535);
  while (end >= first && (u32(end) !== 0x06054b50 || end+22+u16(end+20)!==view.byteLength)) end--;
  if (end < first || u16(end+4) || u16(end+6) || u16(end+8)!==u16(end+10)) throw invalid();
  const count = u16(end+10);
  const directory = u32(end+16);
  const directoryEnd = directory + u32(end+12);
  if (count===0xffff || directoryEnd>end) throw invalid();
  let offset = directory;
  const tex = [];
  for (let i=0;i<count;i++) {
    if (offset+46>directoryEnd || u32(offset)!==0x02014b50) throw invalid();
    const nameLength = u16(offset+28);
    const next = offset+46+nameLength+u16(offset+30)+u16(offset+32);
    if (next>directoryEnd) throw invalid();
    const name = utf8.decode(bytes.subarray(offset+46,offset+46+nameLength));
    if (/\.tex$/i.test(name) && !/(^|\/)__MACOSX\//.test(name)) {
      tex.push({name,flags:u16(offset+8),method:u16(offset+10),compressed:u32(offset+20),size:u32(offset+24),local:u32(offset+42)});
    }
    offset = next;
  }
  const preference = item => /(^|\/)(main|paper|manuscript)\.tex$/i.test(item.name)?0:1;
  return tex.sort((a,b) => preference(a)-preference(b) || a.name.split('/').length-b.name.split('/').length);
}

async function readTexEntry(buffer,entry) {
  const {local,flags,method,compressed,size} = entry;
  const view = new DataView(buffer);
  if ((flags&1) || size>MAX_TEX || local+30>view.byteLength || view.getUint32(local,true)!==0x04034b50) return '';
  const start = local+30+view.getUint16(local+26,true)+view.getUint16(local+28,true);
  if (start+compressed>view.byteLength) return '';
  const data = new Uint8Array(buffer,start,compressed);
  if (method===0) return compressed===size?utf8.decode(data):'';
  if (method!==8) return '';
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const decoder = new TextDecoder();
  let text='', count=0;
  try {
    while (true) {
      const {value,done}=await reader.read();
      if (done) break;
      count+=value.length;
      if (count>size || count>MAX_TEX) return '';
      text+=decoder.decode(value,{stream:true});
    }
    return count===size ? text+decoder.decode() : '';
  } finally {
    await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}

export async function readOverleafSource(file) {
  const fallback = file.name.replace(/\.(zip|tex)$/i,'').replace(/[_-]+/g,' ').trim().slice(0,180);
  if (/\.tex$/i.test(file.name)) {
    if (file.size>MAX_TEX) throw new Error('Select a .tex file smaller than 1 MB.');
    const meta = extractTexMetadata(await file.text());
    return {...meta,title:meta.title||fallback};
  }
  if (!/\.zip$/i.test(file.name)) throw new Error('Choose an Overleaf source ZIP or a .tex file.');
  if (file.size>MAX_ARCHIVE) throw new Error('Choose a ZIP smaller than 50 MB or select the main .tex file.');
  const buffer = await file.arrayBuffer();
  const entries = archiveEntries(buffer);
  if (!entries.length) throw new Error('This ZIP has no .tex files. Select the source ZIP from Overleaf.');
  let best = {title:'',authors:'',description:''};
  let bestScore = -1;
  let readableEntry = false;
  for (const entry of entries.slice(0,24)) {
    let source;
    try { source = await readTexEntry(buffer,entry); }
    catch { continue; }
    if (!source) continue;
    readableEntry = true;
    const meta = extractTexMetadata(source);
    const score = Number(Boolean(meta.title))*4 + Number(Boolean(meta.authors)) + Number(Boolean(meta.description))*2;
    if (score>bestScore) {
      best=meta;
      bestScore=score;
    }
    if (score===7) break;
  }
  if (!readableEntry) throw new Error('The ZIP’s LaTeX files could not be opened. Select the main .tex file directly.');
  return {...best,title:best.title||fallback};
}

// Combine title/authors/abstract from several LaTeX sources: each field comes from the first source that has it,
// because a project often splits them across files (main.tex, abstract.tex, ...).
export function bestMetadata(sources) {
  const result = {title:'',authors:'',description:''};
  for (const source of sources) {
    const meta = extractTexMetadata(String(source).slice(0,MAX_TEX));
    for (const key of Object.keys(result)) if (!result[key]) result[key] = meta[key];
    if (result.title && result.authors && result.description) break;
  }
  return result;
}

// A branch, tag or commit name: no spaces or odd characters, no "..", not starting with "-".
export const GIT_REF=/^(?!-)(?!.*\.\.)[A-Za-z0-9._/@+-]{1,200}$/;
// owner/repo (and optional branch) from a github.com link. The branch comes from a /tree/<branch> link or the explicit second argument.
// File links (/blob/...) and anything else are rejected: they would import different files than the link points to.
export function githubRepo(input, branch = '') {
  try {
    const u = new URL(String(input).trim());
    if (u.protocol!=='https:' || !['github.com','www.github.com'].includes(u.hostname) || u.port || u.username || u.password) return null;
    const match = /^\/([A-Za-z0-9_.-]{1,100})\/([A-Za-z0-9_.-]{1,100}?)(?:\.git)?(?:\/tree\/(.+?))?\/?$/.exec(u.pathname);
    if (!match || match[1]==='.' || match[1]==='..' || match[2]==='.' || match[2]==='..') return null;
    let ref = String(branch || '').trim();
    if (!ref && match[3]) { try { ref = decodeURIComponent(match[3]); } catch { return null; } }
    if (ref && !GIT_REF.test(ref)) return null;
    const base = `https://github.com/${match[1]}/${match[2]}`;
    return {owner:match[1],repo:match[2],ref,url:ref?`${base}/tree/${ref.split('/').map(encodeURIComponent).join('/')}`:base};
  } catch { return null; }
}
