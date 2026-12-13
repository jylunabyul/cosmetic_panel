import os,json,urllib.request,pathlib
root=pathlib.Path(__file__).resolve().parents[1];path=root/'.env.nemotron-v3-state';state=json.loads(path.read_text())if path.exists()else{}
def save():path.write_text(json.dumps(state,indent=2));path.chmod(0o600)
def call(method,url,data=None):
 req=urllib.request.Request('https://n8n-production-3e2d1.up.railway.app/api/v1'+url,headers={'X-N8N-API-KEY':os.environ['n8n_cosmetic_panel'],'Content-Type':'application/json'},data=json.dumps(data).encode()if data is not None else None,method=method)
 return json.load(urllib.request.urlopen(req,timeout=40))
tables=call('GET','/data-tables?limit=100')['data'];byname={x['name']:x for x in tables};specs={
 'panel_runs':{'row_key':'string','run_id':'string','pool_version':'string','model':'string','status':'string','plan_json':'string','expected_count':'number'},
 'panel_responses':{'row_key':'string','run_id':'string','persona_id':'string','source_uuid':'string','model':'string','valid':'boolean','response_json':'string','error_kind':'string','attempts':'number'},
 'panel_reports':{'row_key':'string','run_id':'string','model':'string','pool_version':'string','status':'string','report_json':'string','valid_count':'number'}}
state.setdefault('tables',{})
for name,cols in specs.items():
 t=byname.get(name)
 if t and {x['name']:x['type']for x in t['columns']}!=cols:raise RuntimeError('Existing table schema differs: '+name)
 if not t:t=call('POST','/data-tables',{'name':name,'columns':[{'name':k,'type':v}for k,v in cols.items()]})
 state['tables'][name]=t['id'];save();print('Ready table',name,t['id'])
if 'storage_credential'not in state:
 t=call('POST','/credentials',{'name':'Panel Lab Data Tables API','type':'httpHeaderAuth','data':{'name':'X-N8N-API-KEY','value':os.environ['n8n_cosmetic_panel'],'allowedHttpRequestDomains':'domains','allowedDomains':'n8n-production-3e2d1.up.railway.app'}});state['storage_credential']={'id':t['id'],'name':t['name']};save();print('Created server-only storage credential; value not logged')
