-- PIWS ADMIN AUTHORIZATION
-- Run once in Supabase SQL Editor after paul@paulikeifun.com exists in Authentication > Users.

insert into public.piws_admins (user_id, display_name)
select id, 'Paul Ikeifun'
from auth.users
where lower(email) = 'paul@paulikeifun.com'
on conflict (user_id)
do update set display_name = excluded.display_name;

-- Verification query
select a.user_id, a.display_name, u.email
from public.piws_admins a
join auth.users u on u.id = a.user_id
where lower(u.email) = 'paul@paulikeifun.com';
