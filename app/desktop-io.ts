export interface DesktopIO {readPersonaFile(file:File):Promise<{kind:'file';name:string;text:string}>;saveText(name:string,text:string):Promise<void>;chooseFolder?():Promise<string>}
export const webDesktopIO:DesktopIO={
 async readPersonaFile(file){if(!/\.(txt|md|json)$/i.test(file.name)||file.size>220000)throw Error('只接受 UTF-8 .txt／.md／.json，檔案上限220000 bytes。');const bytes=await file.arrayBuffer();let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{throw Error('檔案不是有效UTF-8，請先以UTF-8另存。')}return {kind:'file',name:file.name,text}},
 async saveText(name,text){const url=URL.createObjectURL(new Blob([text],{type:'application/json;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)} // Browser uses an explicit path field; a desktop shell may inject chooseFolder.
};
