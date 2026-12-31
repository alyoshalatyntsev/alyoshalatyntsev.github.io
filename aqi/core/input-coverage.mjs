import {PLACES} from './places.mjs';

// Keep the denominators and the actual requests on the same station lists.
const ids=type=>Object.keys(PLACES).filter(id=>PLACES[id][3]===type);
const cities=ids('city'),stations=ids('station'),local=ids('local');
export const grids={Beijing:['c0'],'region A':cities.slice(1,30),'region B':cities.slice(30)};
export const profileCities=cities.slice(0,13); // Beijing, Tianjin and Hebei
export const airports=['ZBAA','ZBAD','ZBTJ','ZBSJ','ZBZJ','ZBHH','ZBDS','ZBYN','ZBCF','ZBDT','ZSJN','ZSYT','ZSQD','ZYTL','ZBTL','ZBUL','ZBCD','ZBLA'];
export const weather={wind_speed_10m:'w10',wind_direction_10m:'dir10',wind_speed_100m:'w100',wind_direction_100m:'dir',
  relative_humidity_2m:'rh',temperature_2m:'temp',precipitation:'rain',pressure_msl:'press',boundary_layer_height:'pbl',
  visibility:'vis',shortwave_radiation:'sun',cloud_cover:'cloud',wind_speed_850hPa:'w850',wind_direction_850hPa:'d850'};

const complete=series=>Array.isArray(series)&&series.length===25&&series.every(Number.isFinite);
const files={
  china_cities:[cities,'tracked cities'],china_sites:[stations,'national stations'],
  beijing_all:[local,'Beijing stations'],beijing_extra:[local,'Beijing stations']
};
// Describe the scope of each failed request. A failed file may cover sites
// whose readings are also in the archive, so this is not a lost-reading count.
export function inputCoverage({status,grid}){
  const names=Object.keys(status),scope={};
  function group(matches,unit){
    const sources=names.filter(matches);
    return {affected:sources.filter(k=>!status[k].ok).length,total:sources.length,unit};
  }
  for(const name of names){
    if(status[name].ok)continue;
    const [feed,area]=name.split(' · '),file=files[name.split(' ')[0]];
    if(name==='Weather · profiles'){
      const covered=grid&&cities.filter(id=>Object.values(weather).every(k=>complete(grid[id]?.[k]))).length;
      scope[name]={affected:profileCities.length,total:profileCities.length,unit:'profile cities',covered,gridTotal:cities.length};
    }else if((feed==='Weather'||feed==='CAMS')&&grids[area]){
      scope[name]={affected:grids[area].length,total:cities.length,unit:'cities'};
    }else if(file){
      const [targets,unit]=file;
      scope[name]={affected:targets.length,total:targets.length,unit,requested:true};
    }else if(name==='Airport observations'){
      scope[name]={affected:airports.length,total:airports.length,unit:'airports',requested:true};
    }else if(feed==='Traffic'){
      scope[name]=group(k=>k.startsWith('Traffic · '),'traffic cities');
    }else if(feed==='FIRMS'||feed==='FIRMS weekly'){
      scope[name]=group(k=>k.startsWith(feed+' · '),feed==='FIRMS'?'daily satellite feeds':'weekly satellite feeds');
    }else if(name==='IQAir'){
      scope[name]=group(k=>k==='IQAir'||k==='CAMS · Beijing','external US AQI forecasts');
    }else if(name==='Caiyun'||name==='2345 Tianqi'){
      scope[name]=group(k=>k==='Caiyun'||k==='2345 Tianqi','China AQI forecasts');
    }
  }
  return scope;
}
