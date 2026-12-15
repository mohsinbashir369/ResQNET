export async function apiRequest(path, options={}) {
 const {token:override,...fetchOptions}=options
 const token=override??localStorage.getItem('resqnet-token')
 const headers={Accept:'application/json',...(options.body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:`Bearer ${token}`} : {}),...options.headers}
 let response
 try{response=await fetch(path,{...fetchOptions,headers})}catch(error){if(error.name==='AbortError')throw error;throw new Error('RESQNET API is unavailable. Check the backend connection.')}
 if(response.status===204)return null
 const body=await response.json().catch(()=>({}))
 if(!response.ok){if(response.status===401&&token)window.dispatchEvent(new Event('resqnet-session-expired'));throw new Error(body.error||`API request failed (${response.status})`)}
 return body
}
