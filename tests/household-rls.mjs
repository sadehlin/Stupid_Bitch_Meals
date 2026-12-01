import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

const db=new PGlite();
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const C='cccccccc-cccc-4ccc-8ccc-cccccccccccc', D='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const AB='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', CD='ffffffff-ffff-4fff-8fff-ffffffffffff';
const item='99999999-9999-4999-8999-999999999999';
await db.exec(`create role anon; create role authenticated;
create schema auth; create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid
$$;
grant usage on schema auth to anon, authenticated;`);
await db.exec(await readFile(new URL('../supabase/migrations/202611300001_private_household.sql',import.meta.url),'utf8'));
await db.exec(`insert into auth.users(id) values ('${A}'),('${B}'),('${C}'),('${D}');
insert into public.ss_households(id) values ('${AB}'),('${CD}');
insert into public.ss_household_members(household_id,user_id) values ('${AB}','${A}'),('${AB}','${B}'),('${CD}','${C}');`);
async function role(name,uid=''){
  await db.exec(`reset role; select set_config('request.jwt.claim.sub','${uid}', false); set role ${name};`);
}
await role('authenticated',A);
assert.equal((await db.query('select user_id from public.ss_household_members')).rows[0].user_id,A);
await db.query(`insert into public.ss_household_items(id,household_id,kind,title) values ($1,$2,'shop','Synthetic item')`,[item,AB]);
assert.equal((await db.query('select title,revision from public.ss_household_items')).rows[0].title,'Synthetic item');
await assert.rejects(db.query(`insert into public.ss_household_items(household_id,kind,title) values ($1,'shop','other')`,[CD]),/row-level security/);
await assert.rejects(db.query('update public.ss_household_items set revision=8'),/permission denied/);
await assert.rejects(db.query(`insert into public.ss_household_items(household_id,kind,title,assigned_to) values ($1,'event','Missing date','both')`,[AB]),/check constraint/);
await assert.rejects(db.query(`insert into public.ss_household_members values ($1,$2)`,[AB,D]),/permission denied/);

await role('authenticated',B);
assert.equal((await db.query('select title from public.ss_household_items')).rows[0].title,'Synthetic item');
const shared=(await db.query('update public.ss_household_items set done=true where id=$1 and revision=1 returning done,revision',[item])).rows[0];
assert.deepEqual(shared,{done:true,revision:2});
assert.equal((await db.query('update public.ss_household_items set title=$1 where id=$2 and revision=1 returning id',['stale',item])).rows.length,0);

for(const outsider of [C,D]){
  await role('authenticated',outsider);
  assert.equal((await db.query('select id from public.ss_household_items')).rows.length,0);
  assert.equal((await db.query('delete from public.ss_household_items where id=$1 returning id',[item])).rows.length,0);
}
await role('anon');
await assert.rejects(db.query('select * from public.ss_household_items'),/permission denied/);
await assert.rejects(db.query('select * from public.ss_household_members'),/permission denied/);
await role('authenticated',B);
assert.equal((await db.query('delete from public.ss_household_items where id=$1 and revision=2 returning id',[item])).rows[0].id,item);
await db.close();
console.log('PASS: PostgreSQL household RLS, anonymous/outsider denied, same-household cross-member access, stale edit rejected, membership/ownership locked.');
