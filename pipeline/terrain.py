# Builds public/data/terrain-4096.webp (relief, land colours, sea depth). Run from the repo root;
# needs the Natural Earth inputs in pipeline/.cache and an elevation grid (see elev in the code).
import numpy as np, json, math, sys
from PIL import Image, ImageDraw, ImageFilter
Z=int(sys.argv[1]) if len(sys.argv)>1 else 4
W=int(sys.argv[2]) if len(sys.argv)>2 else 4096; H=W//2
T='/home/claude/terrain/'; NE='/home/claude/ne/'
n=1<<Z; S=256*n
merc=np.zeros((S,S),np.float32)
for x in range(n):
  for y in range(n):
    a=np.asarray(Image.open(f'{T}z{Z}/{x}_{y}.png').convert('RGB')).astype(np.float32)
    merc[y*256:(y+1)*256,x*256:(x+1)*256]=a[...,0]*256+a[...,1]+a[...,2]/256-32768
# reproject to equirect (sample at pixel centres)
lat=(90-(np.arange(H)+0.5)*180/H); lon=(np.arange(W)+0.5)*360/W-180
latc=np.clip(lat,-85.05,85.05)
my=(1-np.log(np.tan(np.radians(latc))+1/np.cos(np.radians(latc)))/math.pi)/2*S-0.5
mx=(lon+180)/360*S-0.5
def bil(img,yy,xx):
  y0=np.floor(yy).astype(int); x0=np.floor(xx).astype(int); fy=yy-y0; fx=xx-x0
  y0c=np.clip(y0,0,S-1); y1c=np.clip(y0+1,0,S-1); x0c=x0%S; x1c=(x0+1)%S
  return (img[y0c][:,x0c]*(1-fx)+img[y0c][:,x1c]*fx)*(1-fy)[:,None]+(img[y1c][:,x0c]*(1-fx)+img[y1c][:,x1c]*fx)*fy[:,None]
elev=bil(merc,my,mx)
elev[lat>84.5,:]=-3500
elev[lat<-84.5,:]=2800
elev=np.clip(elev,-11000,8850)
print('elev',elev.min(),elev.max())
# rasterize polygons
def raster(path,filt=None,scale=1):
  im=Image.new('L',(W*scale,H*scale),0); d=ImageDraw.Draw(im)
  for f in json.load(open(path))['features']:
    if filt and not filt(f['properties']): continue
    g=f['geometry']; polys=g['coordinates'] if g['type']=='MultiPolygon' else [g['coordinates']]
    for p in polys:
      for i,ring in enumerate(p):
        pts=[((x+180)/360*W*scale,(90-y)/180*H*scale) for x,y in ring]
        if len(pts)>2: d.polygon(pts,fill=255 if i==0 else 0)
  if scale>1: im=im.resize((W,H),Image.BOX)
  return np.asarray(im).astype(np.float32)/255
land=raster(NE+'ne_10m_land.geojson',scale=2)
lakes=raster(NE+'ne_10m_lakes.geojson',scale=2)
ice=np.maximum(raster(NE+'ne_10m_glaciated_areas.geojson'),raster(NE+'ne_10m_antarctic_ice_shelves_polys.geojson'))
desert=raster(NE+'ne_10m_geography_regions_polys.geojson',lambda p:p['FEATURECLA'] in ('Desert',))
desert=np.asarray(Image.fromarray((desert*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(W/700))).astype(np.float32)/255
# Antarctica land fully ice
ice[lat<-60,:]=np.maximum(ice[lat<-60,:],land[lat<-60,:])
water=np.clip((1-land)+lakes,0,1)
# hillshade
e=np.where(land>0.5,np.maximum(elev,0),elev*0.02)
px=40075000/W  # metres per pixel at equator
dzdx=(np.roll(e,-1,1)-np.roll(e,1,1))/(2*px*np.cos(np.radians(lat))[:,None].clip(0.15))
dzdy=(np.vstack([e[1:],e[-1:]])-np.vstack([e[:1],e[:-1]]))/(2*px)
ex=float(sys.argv[3]) if len(sys.argv)>3 else 12
gx,gy=dzdx*ex,dzdy*ex
az,alt=math.radians(315),math.radians(45)
lx,ly,lz=math.sin(az)*math.cos(alt),math.cos(az)*math.cos(alt),math.sin(alt)
# x east, y south in image; light from NW => light vector (-x, -y)
nx,ny,nz=-gx,-gy,np.ones_like(gx); nn=np.sqrt(nx*nx+ny*ny+1)
shade=(nx*(-math.sin(az)*-1)*0+nx*-0.5+ny*-0.5+nz*0.7071)/nn/ (math.sqrt(0.25+0.25+0.5))
shade=np.clip(shade,0,1.2)
# colour ramp (elevation m -> rgb)
stops=[(-50,(196,224,190)),(150,(201,228,196)),(500,(214,230,200)),(1000,(228,229,204)),(1800,(232,224,206)),(3000,(224,215,200)),(4600,(226,219,208)),(5800,(238,235,230)),(7000,(250,250,250))]
def ramp(v,stops):
  xs=np.array([s[0] for s in stops],np.float32); out=np.zeros(v.shape+(3,),np.float32)
  for c in range(3): out[...,c]=np.interp(v,xs,np.array([s[1][c] for s in stops],np.float32))
  return out
col=ramp(np.maximum(elev,0),stops)
dry=np.array([242,236,222],np.float32)
col=col*(1-desert[...,None])+dry*desert[...,None]
tund=np.clip((np.abs(lat)-58)/10,0,1)[:,None,None]*0.55
col=col*(1-tund)+np.array([226,230,222],np.float32)*tund
col=col*(1-ice[...,None])+np.array([250,252,253],np.float32)*ice[...,None]
# apply shade (multiply around 1)
k=np.clip(0.55+0.45*shade/0.7071,0.55,1.12)[...,None]
k=1+(k-1)*np.where(ice[...,None]>0.5,0.6,1.0)
landrgb=np.clip(col*k,0,255)
# sea: depth tint
depth=np.clip(-elev,0,8000)
seastops=[(0,(214,234,242)),(200,(205,228,239)),(1000,(190,218,233)),(3000,(176,208,227)),(6000,(164,199,221))]
sea=ramp(depth,seastops)
lakecol=np.array([200,226,238],np.float32)
sea=np.where(lakes[...,None]>0.5,lakecol,sea)
rgb=landrgb*(1-water[...,None])+sea*water[...,None]
out=Image.fromarray(rgb.astype(np.uint8))
out.save(T+f'terrain_{W}.png'); out.save(T+f'terrain_{W}.webp',quality=82,method=6)
np.save(T+f'elev_{W}.npy',elev)
import os; print(os.path.getsize(T+f'terrain_{W}.webp'))
