import subprocess,json,numpy as np
SR=22050;N=1024;HOP=256
M=[("nao-tenho-cabelo","Não tenho cabelo (paródia Eu sou modelo)","MC Modelo"),
("sim-eu-vou","Sim, eu vou! (Minecraft Song)","AuthenticGames"),
("circo-dos-horrores","Rap dos Coringas – Circo dos Horrores","7 Minutoz"),
("kpopper-vs-otaku","Kpopper vs Otaku","Anny Koch"),
("brr-brr-patapim","Brr Brr Patapim vs Shimpanzinni Bananinni","Bruttus")]
out=[]
for id,t,a in M:
    f=f"musicas/{id}.mp3"
    raw=subprocess.run(["ffmpeg","-v","error","-i",f,"-ac","1","-ar",str(SR),"-f","f32le","-"],capture_output=True).stdout
    y=np.frombuffer(raw,np.float32);dur=len(y)/SR
    w=np.hanning(N);nf=1+(len(y)-N)//HOP
    idx=np.arange(N)[None,:]+HOP*np.arange(nf)[:,None]
    S=np.abs(np.fft.rfft(y[idx]*w,axis=1))[:,:180]            # até ~3,8 kHz: graves, caixa e voz
    L=np.log1p(30*S);fl=np.maximum(0,np.diff(L,axis=0)).sum(1);fl=np.r_[0,fl]
    k=int(.5*SR/HOP);base=np.convolve(fl,np.ones(k)/k,'same');d=np.maximum(0,fl-base)
    thr=d.mean()+.6*d.std();pk=[]
    for i in range(3,len(d)-3):
        if d[i]>thr and d[i]==d[i-4:i+5].max(): pk.append((i*HOP/SR+ (N/2-HOP)/SR,float(d[i])))
    pk=[p for p in pk if 1.2<p[0]<dur-.8];st=np.array([p[1] for p in pk])
    ch={}
    for dif,gap,q in [("facil",.55,.55),("medio",.3,.3),("dificil",.17,0)]:
        lim=np.quantile(st,q) if q else 0;ac=[]
        for tm,s in sorted(pk,key=lambda p:-p[1]):
            if s>=lim and all(abs(tm-x)>=gap for x in ac): ac.append(tm)
        ch[dif]=[round(x,3) for x in sorted(ac)]
    print(id,round(dur),'s',{k:len(v) for k,v in ch.items()})
    out.append(dict(id=id,titulo=t,artista=a,arquivo=f"musicas/{id}.mp3",dur=round(dur,2),notas=ch))
open("musicas.js","w").write("/* Gerado por analisar.py: instantes (s) das batidas e acentos de cada música, por dificuldade. */\nconst MUSICAS="+json.dumps(out,ensure_ascii=False,separators=(',',':'))+";\n")
