import {migrateDatabase} from './db-migrations.mjs';
try{process.loadEnvFile(new URL('../.env.local',import.meta.url));}catch(e){if(e.code!=='ENOENT')throw e;}
const raw=process.argv.includes('--test')?process.env.WAKAPLY_TEST_MIGRATION_URL:process.env.WAKAPLY_MIGRATION_URL;
if(!raw){console.error('Set the dedicated Wakaply migration URL in .env.local.');process.exitCode=1;}
else{
 try{await migrateDatabase(raw,{testAuth:process.argv.includes('--test-auth'),onApplied:name=>console.log(`Applied ${name}`)});}
 catch(error){
  // Driver errors can carry query or connection details. Do not serialize them here.
  const safe=error instanceof Error&&/^(Refusing to migrate an unrecognized or nonlocal database\.|Applied migration changed: \d+_[\w-]+\.sql)$/.test(error.message);
  console.error(safe?error.message:'Migration failed. Check that the dedicated database and migration role are configured.');process.exitCode=1;
 }
}