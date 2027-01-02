-- Sve je izmišljeno
truncate users restart identity cascade;
insert into users (email, full_name, role, created_at) values
 ('test@example.com','Test Korisnik','admin', now()-interval '300 days'),('jovana@example.com','Jovana Ristić','editor', now()-interval '200 days'),
 ('mihajlo@example.com','Mihajlo Savić','user', now()-interval '90 days'),('nova@example.com',null,null, now()-interval '1 day');
update users set email_signature='<b>Test Korisnik</b><br>FON Digital' where id=1;
insert into contact_categories(value,label,color,position) values ('it','IT kompanije','indigo',10),('mediji','Mediji','pink',11),('banke','Banke','teal',12) on conflict do nothing;
with p(i,f,l,c,j,g,cat) as (values
 (1,'Milica','Jovanović','Telenor','HR menadžer','Beograd','it'),(2,'Marko','Petrović','Delta','Direktor marketinga','Beograd','banke'),(3,'Ana','Nikolić','NCR Atleos','Employer branding','Beograd','it'),
 (4,'Stefan','Ilić','Levi9','Partnerstva','Novi Sad','it'),(5,'Jelena','Đorđević','Nordeus','HR partner','Beograd','it'),(6,'Nikola','Pavlović','Endava','Menadžer zajednice','Kragujevac','it'),
 (7,'Ivana','Stanković','Infostud','PR','Subotica','mediji'),(8,'Luka','Marić','HTEC','Regrutacija','Niš','it'),(9,'Sara','Kostić','Yettel','Brend menadžer','Beograd','mediji'),
 (10,'Petar','Lazić','Mikroelektronika','Marketing','Beograd',null),(11,'Teodora','Simić','Ubisoft','Događaji','Beograd','it'),(12,'Vuk','Tomić','Schneider Electric','HR','Novi Sad',null),
 (13,'Maja','Radić','Delta','Asistent','Beograd','banke'))
insert into contacts(first_name,last_name,company,job_title,email,mobile_phone,city,category,notes,created_at)
 select f,l,c,j,lower(translate(f||'.'||l,'čćšžđČĆŠŽĐ','ccszdCCSZD'))||'@primer.rs','06412345'||(10+i),g,cat,case when i=1 then 'Upoznali se na sajmu. Zanima ih štand.' end, now()-(i||' hours')::interval from p order by i desc;
insert into contacts(first_name,last_name,company,job_title,email,city,created_at) select 'Kontakt','Broj '||g,'Firma '||(g%20),'Saradnik','k'||g||'@primer.rs','Beograd',now()-((g+40)||' hours')::interval from generate_series(1,40) g;
insert into assignments(project_id,contact_id,user_id,assigned_by,assigned_at) select 1,id,case when id%3=0 then 3 when id%3=1 then 2 else 1 end,'test@example.com',now()-(id||' hours')::interval from contacts where id<=20;
insert into contact_status(project_id,contact_id,communication_status,interest_tag,updated_by,updated_at)
 select 1,id,(array['Poslato','Dobijen odgovor','Poslat follow up','Prihvaćeno','Na čekanju','Odbijeno','Poslati follow up','Neuspelo'])[1+id%8]::status,case when id%4=0 then (select value from interest_tags order by position limit 1) end,'test@example.com',now()-(id||' hours')::interval from contacts where id<=13;
insert into interactions(project_id,contact_id,user_id,type,notes,created_at) select 1,id,1+id%3,(array['email','poziv','linkedin','beleska'])[1+id%4],'Dogovoren razgovor o saradnji.',now()-(id*7||' hours')::interval from contacts where id<=13;
insert into google_tokens(user_id,google_email,refresh_token_enc) values (1,'test@example.com','x');
insert into email_templates(project_id,name,subject,body) values (1,'Poziv na partnerstvo','Partnerstvo na DigiHack-u, {{firma}}','<p>{{oslovljavanje}},</p><p>pozivamo kompaniju <b>{{firma}}</b> da bude partner DigiHack-a.</p>'),(1,'Podsetnik','Podsetnik: {{firma}}','Zdravo {{ime}}, samo da proverim da li je stigao prethodni mejl.');
insert into cc_bcc_options(email,label) values ('tim@example.com','Ceo tim');
insert into attachment_templates(project_id,name,storage_path,mime_type,size_bytes) values (1,'Ponuda za partnere.pdf','a/b.pdf','application/pdf',482133);
insert into emails(project_id,contact_id,user_id,to_email,subject,body,status,scheduled_at,sent_at,message_id,opened_at,open_count,template_id,created_at)
 select 1,c.id,1+c.id%2,c.email,'Partnerstvo na DigiHack-u, '||c.company,'<p>Poštovani,</p><p>pozivamo vas da budete partner.</p>',case when c.id%5=0 then 'scheduled' when c.id%7=0 then 'failed' else 'sent' end,
 case when c.id%5=0 then now()+interval '2 days' else now()-(c.id*30||' hours')::interval end,case when c.id%5<>0 and c.id%7<>0 then now()-(c.id*30||' hours')::interval end,'<m'||c.id||'@x>',case when c.id%2=0 then now()-interval '3 hours' end,c.id%2,1,now()-(c.id*30||' hours')::interval from contacts c where id<=13;
insert into email_accounts(email,from_name,provider,smtp_host,smtp_port,smtp_user,status,last_error) values ('kampanje@example.com','FON Digital','smtp','smtp.example.com',465,'kampanje@example.com','active',null),('stari@example.com','DigiHack','gmail',null,null,null,'broken','Pristup je povučen.');
insert into campaigns(project_id,name,status,created_by,started_at,send_days) values (1,'Partneri DigiHack 2027','active',1,now()-interval '5 days','{1,2,3,4,5}'),(1,'Mediji','draft',1,null,'{1,2,3,4}');
insert into campaign_accounts values (1,1);
insert into campaign_steps(campaign_id,position,delay_days,same_thread,variants) values (1,1,0,false,'[{"subject":"{{ime}}, partnerstvo na DigiHack-u","body":"<p>{{oslovljavanje}},</p><p>{Zdravo|Pozdrav} iz DigiHack tima.</p>"},{"subject":"Predlog za {{firma}}","body":"<p>Kratko pitanje.</p>"}]'),(1,2,3,true,'[{"subject":"","body":"<p>Da li ste stigli da pogledate?</p>"}]');
insert into campaign_leads(campaign_id,contact_id,email,status,next_step,next_send_at,account_id) select 1,id,email,(array['active','active','completed','replied','paused','bounced'])[1+id%6],1+id%2,now()+(id||' hours')::interval,1 from contacts where id<=13;
insert into emails(project_id,contact_id,user_id,to_email,subject,body,status,scheduled_at,sent_at,campaign_id,campaign_lead_id,campaign_step,step_variant,account_id,opened_at,open_count,replied_at)
 select 1,contact_id,1,email,'Partnerstvo na DigiHack-u','<p>Zdravo</p>','sent',now()-interval '2 days',now()-interval '2 days',1,id,1,id%2,1,case when id%2=0 then now()-interval '1 day' end,id%2,case when id%6=3 then now()-interval '5 hours' end from campaign_leads;
insert into inbox_messages(project_id,user_id,contact_id,provider_id,gmail_thread_id,message_id,from_email,from_name,to_email,subject,snippet,body_text,body_html,kind,label,is_read,received_at,campaign_id)
 select 1,1,id,'p'||id,'t'||id,'<r'||id||'@x>',email,first_name||' '||last_name,'test@example.com','Re: Partnerstvo na DigiHack-u','Hvala na pozivu, rado bismo čuli više detalja o saradnji.',
 E'Poštovani,\n\nhvala na pozivu, rado bismo čuli više detalja o saradnji. Kada vam odgovara sastanak?\n\nSrdačan pozdrav,\n'||first_name,case when id%3=0 then '<p>Poštovani,</p><p>hvala na <b>pozivu</b>. Kada vam odgovara sastanak?</p>' end,
 case when id=6 then 'auto_reply' when id=9 then 'bounce' else 'reply' end,case when id%5=0 then 'interested' when id%7=0 then 'meeting' end,id<10,now()-((14-id)*47||' minutes')::interval,case when id%2=0 then 1 end from contacts where id<=13;
insert into inbox_messages(project_id,user_id,contact_id,provider_id,from_email,from_name,to_email,subject,snippet,body_text,kind,is_read,received_at) select 2,1,1,'q1','a@primer.rs','Ana Anić','test@example.com','Pitanje','Zdravo','Zdravo','reply',false,now()-interval '20 minutes';
insert into email_blocklist(value,reason,created_by) values ('sara.kostic@primer.rs','unsubscribe','test@example.com'),('spam.example','manual','test@example.com');
insert into partnerships(project_id,company_id,stage,value,currency,notes) select 1,id,(array['potential','contacted','negotiation','won','lost'])[1+(id%5)::int],id*250,case when id%4=0 then 'RSD' else 'EUR' end,case when id%3=0 then 'Traže štand kod ulaza.' end from companies where name in ('Telenor','Delta','NCR Atleos','Levi9','Nordeus','Endava','Infostud','HTEC');
insert into tasks(project_id,contact_id,user_id,title,notes,due_date,created_by,done_at) values (1,13,1,'Pozvati Milicu oko štanda','Pitati za dimenzije.',current_date-2,1,null),(1,12,1,'Poslati ponudu Delti','',current_date,1,null),(1,null,1,'Spisak partnera za sajt','',current_date+4,1,null),(1,10,3,'Proveriti ugovor','',current_date+12,1,null),(1,11,1,'Prvi poziv','',current_date-5,1,now());
insert into notifications(user_id,kind,title,body,href,read_at,created_at,dedupe_key) select 1,case when id=9 then 'bounce' else 'reply' end,'Odgovor: '||from_name,snippet,'/inbox?m='||id,case when is_read then now() end,received_at,'inbox:'||id from inbox_messages;
insert into audit_log(project_id,contact_id,actor,action,subject,details) values (1,13,'test@example.com','contact.update','Milica Jovanović','{"changes":[{"label":"Grad","from":"Novi Sad","to":"Beograd"}]}'),(1,13,'jovana@example.com','contact.status','Milica Jovanović','{"from":"Poslato","to":"Dobijen odgovor"}');
update contacts set deleted_at=now(), deleted_by='test@example.com' where id in (52,53);
insert into cron_heartbeats(name,last_run_at) values ('emails',now()),('campaigns',now()) on conflict (name) do update set last_run_at=now();
