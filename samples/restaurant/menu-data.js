(function(root){
'use strict';
const menu=[
{id:'jollof',name:'Party Jollof',category:'mains',price:9500,photo:'jollof.webp',alt:'Smoky red jollof rice with grilled chicken and fried plantain',description:'Firewood-inspired smoky jollof, grilled chicken and golden fried plantain.',detail:'A Lagos celebration on a plate: tomato-pepper rice with deeply caramelised edges, chargrilled chicken and sweet ripe plantain.',heat:'Medium'},
{id:'egusi',name:'Egusi & Pounded Yam',category:'mains',price:12500,photo:'egusi.webp',alt:'Melon seed egusi soup, greens, assorted meat and white pounded yam',description:'Melon seed soup, leafy greens, assorted meat and smooth pounded yam.',detail:'A comforting, richly textured melon-seed soup prepared with leafy greens and assorted meat, served with soft pounded yam.',heat:'Medium'},
{id:'catfish',name:'Catfish Pepper Soup',category:'starters',price:8500,photo:'catfish.webp',alt:'Catfish pepper soup in a ceramic bowl with fragrant herbs',description:'Fragrant, warming broth with catfish and traditional spices.',detail:'A light, aromatic broth with tender catfish, layers of traditional pepper soup spice and fresh herbs.',heat:'Hot'},
{id:'asun',name:'Asun & Peppered Goat',category:'starters',price:12000,photo:'asun.webp',alt:'Charred goat meat with red peppers and onion on a dark ceramic plate',description:'Char-grilled goat, fragrant chillies and red onions.',detail:'Smoky bite-sized goat tossed with peppers and aromatics. Designed to share at the start of an evening meal.',heat:'Hot'},
{id:'ofada',name:'Ofada & Ayamase',category:'mains',price:11000,photo:'ofada.webp',alt:'Ofada rice on a green leaf with green pepper ayamase stew and meat',description:'Local rice, green pepper stew and assorted meat.',detail:'Distinctive local rice with deeply flavoured ayamase, a slow-cooked green pepper sauce and assorted meat.',heat:'Hot'},
{id:'suya',name:'Charcoal Beef Suya',category:'starters',price:7500,photo:'suya.webp',alt:'Charred beef skewers with sliced onion, tomatoes and yaji seasoning',description:'Charcoal-seared beef skewers, yaji, onion and tomato.',detail:'A street-grill favourite reimagined for the dining room, with aromatic groundnut-based yaji spice and fresh garnishes.',heat:'Hot'},
{id:'puff',name:'Puff Puff & Zobo',category:'sweets',price:4200,photo:'puff.webp',alt:'Golden round Nigerian puff puff on a handmade ceramic plate',description:'Warm golden puff puff, served with chilled hibiscus zobo.',detail:'Light, pillowy fried dough bites paired with a ruby-red hibiscus drink. The perfect sweet finish to a meal.',heat:'Mild'},
{id:'zobo',name:'House Zobo',category:'drinks',price:2800,photo:'zobo.webp',alt:'Ruby chilled hibiscus zobo in a tall glass with orange garnish',description:'Chilled hibiscus, ginger and citrus, served over ice.',detail:'A jewel-toned house hibiscus cooler layered with ginger and citrus. Alcohol-free.',heat:'Mild'},
{id:'pineapple',name:'Lagos Golden Hour',category:'drinks',price:4500,photo:'mocktail.webp',alt:'Pineapple and ginger mocktail in an elegant coupe glass',description:'Pineapple, ginger and lime in a bright alcohol-free mocktail.',detail:'A refreshing blend of pineapple, fragrant ginger and fresh lime, finished with a delicate garnish. Alcohol-free.',heat:'Mild'}
];
const categories={all:'All dishes',starters:'Small plates',mains:'Main courses',sweets:'Sweet finishes',drinks:'Drinks'};
const formatMoney=n=>'₦'+n.toLocaleString('en-NG');
function filter(options={}){
 const {category='all',query='',sort='featured'}=options;
 const q=String(query).trim().toLowerCase();
 const list=menu.filter(p=>(category==='all'||p.category===category)&&(!q||[p.name,p.description,categories[p.category],p.heat].join(' ').toLowerCase().includes(q)));
 if(sort==='price-asc')list.sort((a,b)=>a.price-b.price);
 if(sort==='price-desc')list.sort((a,b)=>b.price-a.price);
 return list;
}
const api={menu,categories,formatMoney,filter,get:id=>menu.find(p=>p.id===id)};
if(typeof module==='object'&&module.exports)module.exports=api;else root.EkoMenu=api;
})(globalThis);
