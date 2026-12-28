import {readFile,writeFile} from 'node:fs/promises';
const [flag,id]=process.argv.slice(2);
if(flag!=='--project-id'||!/^appgprj_[a-zA-Z0-9]+$/.test(id||''))throw Error('Usage: node scripts/configure-site.mjs --project-id <fresh-site-id>');
const template=JSON.parse(await readFile('.openai/hosting.template.json','utf8'));
await writeFile('.openai/hosting.json',JSON.stringify({...template,project_id:id})+'\n',{flag:'wx',mode:0o600});
console.log('Local hosting binding configured. No deployment or access changes were made.');
