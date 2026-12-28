import {readFileSync,writeFileSync,existsSync} from 'node:fs';
const id=process.argv[2], target=new URL('../.openai/hosting.json',import.meta.url);
if(!id||!/^appgprj_[a-z0-9]+$/.test(id))throw Error('Supply the ID of your own separately created, owner-private static Site.');
if(existsSync(target))throw Error('Existing local configuration not overwritten.');
const template=JSON.parse(readFileSync(new URL('../.openai/hosting.template.json',import.meta.url)));
writeFileSync(target,JSON.stringify({project_id:id,...template},null,2)+'\n',{flag:'wx',mode:0o600});
console.log('Local configuration created only. No Site access or publication was performed.');
