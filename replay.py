import json,subprocess,re,os,sys,shutil
from concurrent.futures import ThreadPoolExecutor
W=os.environ.get('PROOF_WORK','/home/claude/work'); R=os.environ.get('PROOF_REPO','/home/claude/socratink')
C=json.load(open(os.environ.get('PROOF_COMMITS',W+'/commits.json')))
def sh(cmd,cwd,t=300,env=None):
    p=subprocess.Popen(cmd,cwd=cwd,shell=isinstance(cmd,str),stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,errors='replace',start_new_session=True,env=env)
    try: o,_=p.communicate(timeout=t); return p.returncode,o
    except subprocess.TimeoutExpired:
        os.killpg(p.pid,9); o,_=p.communicate(); return 124,o
def flags(wt,f):
    try: s=json.load(open(wt+'/package.json'))['scripts']
    except Exception: return []
    for v in s.values():
        if f in v: return ['--import','tsx'] if '--import tsx' in v else []
    return ['--import','tsx'] if f.startswith('scripts/') and os.path.exists(wt+'/node_modules/tsx') else []
def needsdist(wt,f):
    try: t=open(f'{wt}/{f}').read()
    except Exception: return False
    return 'dist' in t or 'browser-harness' in t or 'playwright' in t
BROWSER=os.environ.get('REPLAY_BROWSER')=='1'
def browser(wt,f,seen=None):
    seen=seen if seen is not None else set()
    p=os.path.normpath(f'{wt}/{f}')
    if p in seen or not os.path.exists(p): return False
    seen.add(p); t=open(p,errors='replace').read()
    if re.search(r"from ['\"]playwright|import\(['\"]playwright|@axe-core/playwright",t): return True
    return any(browser(wt,os.path.relpath(os.path.join(os.path.dirname(p),m),wt),seen) for m in re.findall(r"from ['\"](\.[^'\"]+)['\"]",t) if '/src/' not in m)
def runtests(wt,tests):
    res={}
    env={**os.environ,'CI':'1','FORCE_COLOR':'0','NO_COLOR':'1'}
    for f in tests:
        if not os.path.exists(f'{wt}/{f}'): continue
        if browser(wt,f)!=BROWSER: res[f]=dict(rc=None,ok=[],bad=[],err=[],nobrowser=True,fails=[],msgs=[]); continue
        rc,o=sh(['node',*flags(wt,f),'--test','--test-reporter=tap','--test-timeout=60000',f],wt,150,env)
        ok=re.findall(r'^\s*ok \d+ - (.*?)(?: # .*)?$',o,re.M); bad=re.findall(r'^\s*not ok \d+ - (.*?)(?: # .*)?$',o,re.M)
        err=re.findall(r"(?:SyntaxError|ERR_MODULE_NOT_FOUND|does not provide an export|is not a function|Cannot find)[^\n]{0,160}",o)
        res[f]=dict(rc=rc,ok=ok,bad=bad,err=err[:6],nobrowser=bool(re.search(r"Executable doesn't exist|browserType.launch",o)),fails=[(a,b[:200]) for a,b in re.findall(r"not ok \d+ - (.*?)\n[\s\S]*?error: (?:\|-\n\s*)?(.{0,300})",o)][:40],msgs=re.findall(r"error: (?:\|-\n\s*)?(.{0,300})",o)[:12])
    return res
def one(s):
    out=f'{W}/replay/{s}.json'
    if os.path.exists(out): return s,'have'
    v=C[s]
    if not v['tests']: return s,'notests'
    wt=os.environ.get('PROOF_WT','/home/claude/wt')+'/'+s
    sh(['git','-C',R,'worktree','remove','--force',wt],R); shutil.rmtree(wt,ignore_errors=True)
    rc,o=sh(['git','-C',R,'worktree','add','--detach','-f',wt,v['full']],R)
    if rc: return s,'wt '+o[-200:]
    rec={'sha':s}
    try:
        rc,o=sh('pnpm install --frozen-lockfile --ignore-scripts --prefer-offline',wt,400); rec['install']=rc
        if rc: rec['installlog']=o[-600:]
        if BROWSER: rec['browsers'],_=sh('pnpm exec playwright install chromium webkit',wt,300)
        dist=any(needsdist(wt,f) for f in v['tests'] if browser(wt,f)==BROWSER)
        def build():
            if dist:
                rc,o=sh('pnpm exec vite build && pnpm exec vite build --config vite.config.ui.ts',wt,200); return rc
        rec['build_new']=build()
        rec['new']=runtests(wt,v['tests'])
        # put the old product code back, keep the new tests and scripts
        for st,p in v['src']:
            if re.search(r'\.test\.(ts|mjs|tsx)$',p) or p in('package.json',): continue
            if st=='A': continue  # old code never imports a file added by the fix; the new tests may
            else: sh(['git','checkout',v['full']+'^1','--',p],wt)
        rec['build_old']=build()
        rec['old']=runtests(wt,v['tests']); rec['stubs']=[]
        for _ in range(8):   # an export the fix added: stand in a function that throws, so the other tests still run
            miss=set()
            for f,r in rec['old'].items():
                for e in r['err']:
                    m=re.search(r"requested module '([^']+)' does not provide an export named '([^']+)'",e)
                    if m: miss.add((m[1].split('/')[-1],m[2],f))
            if not miss: break
            hit=set()
            for base,name,f in miss:
                for st,p in v['src']:
                    if p.split('/')[-1]==base and os.path.exists(f'{wt}/{p}') and st!='A':
                        if (p,name) in hit: continue
                        open(f'{wt}/{p}','a').write(f"\nexport const {name}: any = () => {{ throw new Error('STUB_MISSING_EXPORT {name}'); }};\n" if p.endswith(('.ts','.tsx')) else f"\nexport const {name} = () => {{ throw new Error('STUB_MISSING_EXPORT {name}'); }};\n"); hit.add((p,name))
            if not hit: break
            rec['stubs']+=[list(h) for h in hit]
            rec['old'].update(runtests(wt,sorted({m[2] for m in miss})))
    except Exception as e: rec['crash']=repr(e)
    finally:
        json.dump(rec,open(out,'w'))
        sh(['git','-C',R,'worktree','remove','--force',wt],R); shutil.rmtree(wt,ignore_errors=True)
    return s,'done'
if __name__=='__main__':
    ids=sys.argv[2:] or sorted(C)
    if ids and '/' in ids[0]:
        i,n=map(int,ids[0].split('/')); ids=[x for k,x in enumerate(sorted(C)) if k%n==i-1]
    with ThreadPoolExecutor(int(sys.argv[1])) as ex:
        for s,m in ex.map(one,ids): print(s,m,flush=True)
