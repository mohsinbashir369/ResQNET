import {Component} from 'react'

export default class AppErrorBoundary extends Component {
  state={failed:false}
  static getDerivedStateFromError(){return {failed:true}}
  componentDidCatch(error){console.error('RESQNET screen rendering failed',error)}
  render(){
    if(!this.state.failed)return this.props.children
    return <main className="grid min-h-screen place-items-center p-5">
      <section role="alert" className="glass-panel max-w-md rounded-2xl p-6">
        <h1 className="text-lg font-semibold text-blue-200">RESQNET could not display this screen</h1>
        <p className="mt-3 text-sm text-slate-400">Your saved backend records remain available. Reload to reconnect to the current server state.</p>
        <button onClick={()=>window.location.reload()} className="mt-5 rounded-lg bg-blue-500 px-4 py-2 text-sm font-bold">Reload dashboard</button>
      </section>
    </main>
  }
}
