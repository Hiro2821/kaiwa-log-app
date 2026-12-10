-- Apply in a new, private Free project. Client has SELECT and RPC only.
create table if not exists public.conversation_changes (
 owner uuid not null default auth.uid(),
 bucket text not null,
 item text not null,
 version bigint not null,
 sequence bigint generated always as identity,
 payload jsonb,
 primary key(owner,bucket,item)
);
alter table public.conversation_changes enable row level security;
revoke all on public.conversation_changes from public, anon, authenticated;
grant select on public.conversation_changes to authenticated;
drop policy if exists own_conversations on public.conversation_changes;
create policy own_conversations on public.conversation_changes for select to authenticated using(owner=(select auth.uid()));
create index if not exists conversation_sequence on public.conversation_changes(owner,sequence);
create or replace function public.conversation_write(b text,i text,base bigint,body jsonb)
returns bigint language plpgsql security definer set search_path='' as $$
declare u uuid := auth.uid(); v bigint;
begin
 if u is null or b not in ('records','people','notes','categories','groups') or i is null or length(i)>500 then
   raise exception 'invalid request';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text,0));
 select version into v from public.conversation_changes where owner=u and bucket=b and item=i;
 if coalesce(v,0)<>base then return -1; end if;
 insert into public.conversation_changes(owner,bucket,item,version,payload) values(u,b,i,base+1,body)
 on conflict(owner,bucket,item) do update set version=excluded.version,payload=excluded.payload,sequence=default;
 return base+1;
end $$;
revoke all on function public.conversation_write(text,text,bigint,jsonb) from public,anon;
grant execute on function public.conversation_write(text,text,bigint,jsonb) to authenticated;
