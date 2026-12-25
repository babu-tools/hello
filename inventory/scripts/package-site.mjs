import { existsSync, readFileSync } from 'node:fs';
import { resolve, isAbsolute } from 'node:path';
import { spawnSync } from 'node:child_process';
const archive=process.argv[2];
if(!archive || !isAbsolute(archive)) throw new Error('Pass an absolute archive path');
const inputs=['.openai/hosting.json','dist/server','dist/client','drizzle'];
for(const input of inputs) if(!existsSync(input)) throw new Error(`Missing deployment input: ${input}`);
const journal=JSON.parse(readFileSync('drizzle/meta/_journal.json','utf8'));
for(const migration of journal.entries) if(!existsSync(`drizzle/${migration.tag}.sql`)) throw new Error(`Missing migration: ${migration.tag}`);
// Sites discovers migrations at the archive root. dist/.openai is only build
// metadata and must not be the sole location of production migration files.
const result=spawnSync('tar',['--exclude=*.map','-cf',archive,...inputs],{stdio:'inherit'});
if(result.status!==0) throw new Error('Packaging failed');
const files=spawnSync('tar',['-tf',archive],{encoding:'utf8'}).stdout.split('\n');
for(const migration of journal.entries) if(!files.includes(`drizzle/${migration.tag}.sql`)) throw new Error('Migration missing from archive root');
console.log(JSON.stringify({archive:resolve(archive),migrations:journal.entries.length}));
