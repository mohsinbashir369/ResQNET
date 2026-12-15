const jsxDefined={
 meta:{type:'problem',schema:[],messages:{missing:'JSX component {{name}} is not defined.'}},
 create(context){return {JSXOpeningElement(node){
  let name=node.name
  while(name.type==='JSXMemberExpression')name=name.object
  if(name.type!=='JSXIdentifier'||!/^[$A-Z]/.test(name.name))return
  let scope=context.sourceCode.getScope(node)
  while(scope){if(scope.variables.some(variable=>variable.name===name.name))return;scope=scope.upper}
  context.report({node:node.name,messageId:'missing',data:{name:name.name}})
 }}}
}
export default [{
 files:['src/**/*.{js,jsx}'],
 languageOptions:{ecmaVersion:'latest',sourceType:'module',parserOptions:{ecmaFeatures:{jsx:true}},globals:Object.fromEntries(['window','document','navigator','localStorage','console','fetch','WebSocket','AbortController','Event','URLSearchParams','setTimeout','clearTimeout','setInterval','clearInterval','requestAnimationFrame'].map(name=>[name,'readonly']))},
 plugins:{local:{rules:{'jsx-defined':jsxDefined}}},
 rules:{'no-undef':'error','local/jsx-defined':'error'}
}]
