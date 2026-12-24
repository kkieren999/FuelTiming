import {readFileSync,writeFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
const dir=new URL('./',import.meta.url);
const src=readFileSync(new URL('scorecard.ts',dir),'utf8');
const js=stripTypeScriptTypes(src,{mode:'strip'}).replace(/^export\s+/gm,'');
const template=readFileSync(new URL('scorecard-preview.template.html',dir),'utf8');
writeFileSync(new URL('scorecard-preview.html',dir),template.replace('/*__ENGINE__*/',js));
