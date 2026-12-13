"""Deploy Nemotron v3 endpoints to the workflow recorded in private state."""
import json,os,urllib.request
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
STATE=ROOT/'.env.nemotron-v3-state'
def main():
 state=json.loads(STATE.read_text());legacy=json.loads((ROOT/'.env.n8n-deploy').read_text());key=os.environ['n8n_cosmetic_panel']
 def save():STATE.write_text(json.dumps(state,indent=2));STATE.chmod(0o600)
 def call(method,path,body=None):
  r=urllib.request.Request('https://n8n-production-3e2d1.up.railway.app/api/v1'+path,method=method,headers={'X-N8N-API-KEY':key,'Content-Type':'application/json'},data=json.dumps(body,ensure_ascii=False).encode()if body is not None else None)
  with urllib.request.urlopen(r,timeout=120)as response:return json.load(response)
 source=json.loads((ROOT/'n8n/nemotron-v3.json').read_text())
 for node in source['nodes']:
  if node['type']=='n8n-nodes-base.httpRequest':
   p=node['parameters'];p.pop('headerParameters',None);p['sendHeaders']=False
   if node['name']=='Load official pool':
    p['authentication']='none';p.pop('genericAuthType',None);node.pop('credentials',None)
   elif node['name'] in ['Read stored rows','Upsert stored rows','Allocate response rows','Read official profiles']:
    node['credentials']={'httpHeaderAuth':state['storage_credential']}
   else:
    p['authentication']='predefinedCredentialType';p['nodeCredentialType']='googlePalmApi';node['credentials']={'googlePalmApi':legacy['gemini_credential']}
 payload={k:source[k]for k in ['name','nodes','connections','settings']}
 if state.get('workflow_id'):result=call('PUT','/workflows/'+state['workflow_id'],payload)
 else:
  listed=call('GET','/workflows?limit=100')
  if any(w['name']==source['name']for w in listed['data'])or listed.get('nextCursor'):raise RuntimeError('Restore local state before creating the validation workflow')
  result=call('POST','/workflows',payload);state['workflow_id']=result['id'];save()
 call('POST','/workflows/'+state['workflow_id']+'/activate',{})
 assert call('GET','/workflows/'+state['workflow_id'])['active']
 print('Activated workflow:',state['workflow_id'])
 print('Endpoints: /webhook/panel-lab-v3-runs and /webhook/panel-lab-v3-report')
if __name__=='__main__':main()
