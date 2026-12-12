'use client';
import {useState} from 'react';
import {programme} from '@/lib/programme.mjs';
import type {Submission,SubmissionPage,AdminQuery} from '@/lib/submissions';
const labels={attend:'Attending',sponsor:'Sponsorship',speak:'Speakers'};
function date(value:string){return new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/London'}).format(new Date(value));}

function interestDetails(submission: Submission): [string, string | undefined][] {
  const { type, topic, details } = submission;
  switch (type) {
    case 'attend':
      return [
        ['Role', topic],
        ['Country', details?.country],
        ['Technical interests', details?.interests?.map(id => programme.find(area => area.id === id)?.interest).filter(Boolean).join(', ')],
      ];
    case 'sponsor':
      return [
        ['Partnership interest', topic],
        ['Sponsorship objectives', details?.sponsorship_objectives?.join(', ')],
        ['Partnership timing', details?.partnership_timing],
      ];
    case 'speak':
      return [
        ['Talk topic', topic],
        ['Contribution type', details?.contribution_type],
        ['Programme area', details?.talk_area === 'other' ? 'Other' : programme.find(area => area.id === details?.talk_area)?.title],
        ['Session level', details?.session_level],
      ];
  }
}
export default function AdminDashboard({result,query,email}:{result:SubmissionPage;query:AdminQuery;email:string}){
  const [selected,setSelected]=useState<Submission|null>(null);const [error,setError]=useState('');const [pending,setPending]=useState(false);
  const {records,counts,total,page,pages}=result;
  function href(type=query.type,nextPage=1){const params=new URLSearchParams({type,page:String(nextPage)});if(query.q)params.set('q',query.q);return `/admin?${params}`;}
  async function logout(){setPending(true);try{const response=await fetch('/api/admin/session',{method:'DELETE'});if(!response.ok)throw new Error();window.location.assign('/admin');}catch{setError('Could not sign out. Please try again.');setPending(false);}}
  return <section className="section-pad admin-dashboard"><div className="admin-heading"><div><p className="eyebrow">BUILD EUROPE / ADMIN DASHBOARD</p><h1 className="page-title">Your interested community.</h1><p className="admin-subtitle">Attendance, partnerships, and voices for what comes next.</p><p className="admin-account">Signed in as {email}</p></div><div className="admin-actions"><a href="/admin/tickets" className="admin-secondary">Tickets ↗</a><a href="/admin/check-in" className="admin-secondary">Check-in ↗</a><a href={href(query.type,page)} className="admin-secondary">Refresh ↻</a><button className="admin-secondary" onClick={logout} disabled={pending}>{pending?'Signing out…':'Sign out'}</button></div></div>
  {error&&<p role="alert" className="error">{error}</p>}
  <nav className="admin-stats" aria-label="Interest categories">{[{label:'All interested users',value:counts.all,type:'all'},{label:'Attending',value:counts.attend,type:'attend'},{label:'Sponsorship',value:counts.sponsor,type:'sponsor'},{label:'Speakers',value:counts.speak,type:'speak'}].map(stat=><a key={stat.type} href={href(stat.type)} aria-current={query.type===stat.type?'page':undefined}><span>{stat.label}</span><strong>{stat.value}</strong></a>)}</nav>
  <form action="/admin" method="get" className="admin-search-form"><div className="admin-toolbar"><label>Search interested users<input type="search" name="q" maxLength={150} defaultValue={query.q} placeholder="Name, email, organisation or role"/></label><label>Category<select name="type" defaultValue={query.type}><option value="all">All interested users</option><option value="attend">Attending</option><option value="sponsor">Sponsorship</option><option value="speak">Speakers</option></select></label><button className="button dark">Search ↗</button></div></form>
  <div className="admin-result-heading"><h2>{query.type==='all'?'All interested users':labels[query.type as keyof typeof labels]}</h2><p className="admin-results" role="status">{total} {total===1?'submission':'submissions'}{query.q?' matching your search':''} · Newest first</p></div>
  {records.length?<div className="admin-table-wrap"><table className="admin-table"><caption className="sr-only">{query.type==='all'?'All interest registrations':labels[query.type as keyof typeof labels]}</caption><thead><tr><th scope="col">Name & email</th><th scope="col">Organisation</th><th scope="col">Category</th><th scope="col">Received</th><th scope="col">Details</th></tr></thead><tbody>{records.map(row=><tr key={row.id}><td><strong>{row.name}</strong><span>{row.email}</span></td><td>{row.company||'—'}</td><td><span className={`admin-badge ${row.type}`}>{labels[row.type]}</span></td><td>{date(row.created_at)}</td><td><button className="admin-view" aria-expanded={selected?.id===row.id} aria-controls="submission-detail" onClick={()=>setSelected(selected?.id===row.id?null:row)}>View<span className="sr-only"> {row.name}</span> ↗</button></td></tr>)}</tbody></table></div>:<div className="admin-empty"><h2>{counts.all?'No matching submissions.':'Your community starts here.'}</h2><p>{counts.all?'Try another category or search term.':'New expressions of interest will appear here as people register.'}</p>{query.q&&<a href={href(query.type).split('&q=')[0]} className="text-link">Clear search ↗</a>}</div>}
  {pages>1&&<nav className="admin-pagination" aria-label="Registration pages">{page>1?<a href={href(query.type,page-1)}>← Previous</a>:<span/>}<span>Page {page} of {pages}</span>{page<pages?<a href={href(query.type,page+1)}>Next →</a>:<span/>}</nav>}
  <section id="submission-detail" aria-label="Submission details">{selected&&<div className="admin-detail">
    <div className="admin-heading"><div><p className="eyebrow">{labels[selected.type]}</p><h2>{selected.name}</h2></div><button className="admin-secondary" onClick={()=>setSelected(null)}>Close details ×</button></div>
    <dl>{[
      ['Email', selected.email],
      ['Organisation', selected.company],
      ...interestDetails(selected),
      ['Message', selected.message],
      ['Received', date(selected.created_at)],
      ['Contact consent', selected.consent ? 'Agreed' : 'Not recorded'],
      ['Reference', selected.id],
    ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || 'Not provided'}</dd></div>)}</dl>
  </div>}</section>
  <p className="admin-note">Counts show submissions in each category. One person can express more than one interest. Attending entries are interest registrations, not confirmed tickets.</p></section>;
}
