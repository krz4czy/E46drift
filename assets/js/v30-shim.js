
/* GitHub Pages asset shim: binary assets are base64 in window.__ASSETS__
   (the connector pushes UTF-8 only). Map asset URLs to Blob URLs. */
(function(){
  var cache={};
  function blobUrl(path){
    if(cache[path])return cache[path];
    var b64=window.__ASSETS__&&window.__ASSETS__[path];
    if(!b64)return null;
    var bin=atob(b64),bytes=new Uint8Array(bin.length);
    for(var i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
    var type=path.endsWith('.glb')?'model/gltf-binary':
      path.endsWith('.mp3')?'audio/mpeg':
      path.endsWith('.png')?'image/png':'image/jpeg';
    cache[path]=URL.createObjectURL(new Blob([bytes],{type:type}));
    return cache[path];
  }
  function mapUrl(url){
    if(typeof url!=='string')return url;
    var path=url.split('?')[0];
    if(window.__ASSETS__&&window.__ASSETS__[path]){
      var u=blobUrl(path); if(u)return u;
    }
    return url;
  }
  window.__assetBlobUrl=mapUrl;
  var origFetch=window.fetch.bind(window);
  window.fetch=function(input,init){
    var url=typeof input==='string'?input:(input&&input.url);
    var mapped=url?mapUrl(url):url;
    if(mapped&&mapped!==url)return origFetch(mapped,init);
    return origFetch(input,init);
  };
  if(window.THREE){
    if(THREE.GLTFLoader){
      var origGltf=THREE.GLTFLoader.prototype.load;
      THREE.GLTFLoader.prototype.load=function(url,onLoad,onProgress,onError){
        return origGltf.call(this,mapUrl(url),onLoad,onProgress,onError);
      };
    }
    if(THREE.TextureLoader){
      var origTex=THREE.TextureLoader.prototype.load;
      THREE.TextureLoader.prototype.load=function(url,onLoad,onProgress,onError){
        return origTex.call(this,mapUrl(url),onLoad,onProgress,onError);
      };
    }
  }
})();
