import json,math,itertools,random,sys
R='research/pour/'
key=json.load(open(R+'key.json'));W,H=key['width'],key['height'];pours=key['pours'][:70]
def wil(k,n,z=1.959964):
    p=k/n;d=1+z*z/n;c=(p+z*z/2/n)/d;h=z*math.sqrt(p*(1-p)/n+z*z/4/n/n)/d;return c-h,c+h
RED,CT,FINE={'mismatch'},{'unsure','odd','faceDown'},{'match','matchedEarlier','looksLike'}
appdir=sys.argv[1] if len(sys.argv)>1 else 'app'
import os
def app(p):
    f=R+'answers/dropped/app/%s.json'%p['id'] 
    f2=R+'answers/dropped/%s.json'%p['id']
    f=next((x for x in (f,f2) if appdir=='dropped' and os.path.exists(x)),R+'answers/app/%s.json'%p['id'])
    a=json.load(open(f));res=['none']*9
    anyred=False;out=0
    if 'pills' not in a: return res,False,0,0
    for i,k in enumerate(p['pills']):
        x,y,w,h=k['box'];st=[]
        for m in a['pills']:
            b=m['box'];cx=(b['x']+b['width']/2)*W;cy=(b['y']+b['height']/2)*H
            if x<=cx<=x+w and y<=cy<=y+h: st.append(m['state'])
        res[i]='red' if any(s in RED for s in st) else 'ct' if any(s in CT for s in st) else 'fine' if st else 'none'
    hits=0
    for m in a['pills']:
        b=m['box'];cx=(b['x']+b['width']/2)*W;cy=(b['y']+b['height']/2)*H
        hits+=any(k['box'][0]<=cx<=k['box'][0]+k['box'][2] and k['box'][1]<=cy<=k['box'][1]+k['box'][3] for k in p['pills'])
    return res,any(m['state'] in RED for m in a['pills']),len(a['pills']),len(a['pills'])-hits
def plain(p):
    a=json.load(open(R+'answers/plain/%s.json'%p['id']))['answer']
    if a is None: return ['ct']*9,False,0,0
    pts=a['pills'];n=len(pts);L=.15*W
    # DP over masks of points, penalty for unmatched large
    from functools import lru_cache
    d=[[math.hypot(k['box'][0]+k['box'][2]/2-q['x']*W,k['box'][1]+k['box'][3]/2-q['y']*H) for q in pts] for k in p['pills']]
    @lru_cache(None)
    def f(i,m):
        if i==9:return 0,()
        c,r=f(i+1,m);best=(c+1e7,(None,)+r)
        for j in range(n):
            if not m>>j&1 and d[i][j]<=L:
                c,r=f(i+1,m|1<<j)
                if c+d[i][j]<best[0]:best=(c+d[i][j],(j,)+r)
        return best
    mp={'does_not_match':'red','cant_tell':'ct','matches':'fine'}
    r=f(0,0)[1]
    global maxd
    maxd=max([maxd]+[d[i][j] for i,j in enumerate(r) if j is not None])
    return ['none' if j is None else mp[pts[j]['answer']] for j in r],any(q['answer']=='does_not_match' for q in pts),n,0
maxd=0
def boot(v):
    rnd=random.Random(5);n=len(v);xs=sorted(sum(rnd.choices([a for a in v],k=n)[i][0] for i in range(0)) if 0 else (lambda s:sum(a for a,_ in s)/sum(b for _,b in s))(rnd.choices(v,k=n)) for _ in range(4000));return xs[100],xs[3899]
def tab(fn):
    S=[(p,)+fn(p) for p in pours];rows={}
    wi=lambda p:[k['role'] for k in p['pills']].index('wrong')
    for nm,kinds in (('all',('alike','different')),('alike',('alike',)),('diff',('different',))):
        s=[x for x in S if x[0]['kind'] in kinds]
        for r in ('red','fine','ct','none'):
            k=sum(x[1][wi(x[0])]==r for x in s);rows[f'wrong {nm} {r}']=(k,len(s),*wil(k,len(s)))
    for r in ('red','ct','fine','none'):
        v=[(sum(x[1][i]==r for i in range(9) if x[0]['pills'][i]['role']=='right'),sum(k['role']=='right' for k in x[0]['pills'])) for x in S]
        k=sum(a for a,_ in v);rows['right '+r]=(k,sum(b for _,b in v),*(boot(v) if k else wil(0,70)))
    for nm,s,g in (('count9',S,lambda x:x[3]==9),('wrongpour anyred',[x for x in S if x[0]['kind']!='none'],lambda x:x[2]),('clean anyred',[x for x in S if x[0]['kind']=='none'],lambda x:x[2])):
        k=sum(map(g,s));rows[nm]=(k,len(s),*wil(k,len(s)))
    print('unplaced marks',[(x[0]['id'],x[4]) for x in S if x[4]],'counts!=9',[(x[0]['id'],x[3]) for x in S if x[3]!=9],'pills never found',[(x[0]['id'],i,x[0]['pills'][i]['role']) for x in S for i in range(9) if x[1][i]=='none'])
    return rows,S
A,SA=tab(app);B,SB=tab(plain)
for k in A: print(k.ljust(20),*('%d/%d %.1f-%.1f'%(r[0],r[1],r[2]*100,r[3]*100) for r in (A[k],B[k])),sep='  ')
print('max pair dist frac',maxd/W)
wi=lambda p:[k['role'] for k in p['pills']].index('wrong') if p['kind']!='none' else None
json.dump({x[0]['id']:(x[0]['kind'],wi(x[0]),x[1],y[1]) for x,y in zip(SA,SB)},open('/tmp/pt270/audit/res_%s.json'%appdir,'w'))
print('plain false red by pour',[(x[0]['id'],x[0]['kind'],sum(x[1][i]=='red' for i in range(9) if i!=wi(x[0])),x[0]['labelName']) for x in SB if any(x[1][i]=='red' for i in range(9) if i!=wi(x[0]))])
print('app false red by pour',[(x[0]['id'],x[0]['kind'],sum(x[1][i]=='red' for i in range(9) if i!=wi(x[0])),x[0]['labelName']) for x in SA if any(x[1][i]=='red' for i in range(9) if i!=wi(x[0]))])
print('plain missed',[(x[0]['id'],x[1][wi(x[0])]) for x in SB if x[0]['kind']!='none' and x[1][wi(x[0])]!='red'])
