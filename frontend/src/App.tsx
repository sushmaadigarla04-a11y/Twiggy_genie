import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, BadgeCheck, Bell, Bot, Check,
  ChevronDown, Clock3, Compass, Leaf, LogOut, MapPin, Menu, MessageCircle,
  Mic, MicOff, Minus, Plus, Search, Send, Settings, ShieldCheck, ShoppingBag, SlidersHorizontal,
  Sparkles, Star, Store, Trash2, Truck, UserRound, UtensilsCrossed, Volume2, VolumeX, X,
} from 'lucide-react'
import { API_BASE_URL, api, token } from './api'

type Restaurant = { id:string; name:string; city:string; cuisine:string; rating:number; is_open:boolean; price_band:number; starting_price?:number|null; description:string }
type Dish = { id:string; restaurant_id:string; name:string; veg_type:string; price:number; rating:number; prep_minutes:number; allergens:string[]; jain_friendly:boolean; spice_level:number }
type Cart = { cart_id:string; restaurant?:{id:string;name:string;city?:string;cuisine?:string}|null; items:Array<{id:string;dish_id:string;name:string;price:number;quantity:number;line_total:number;restaurant_name?:string;cuisine?:string}>; subtotal:number; delivery_fee:number; total:number }
type Order = { id:string; status:string; total:number; subtotal:number; delivery_fee:number; estimated_delivery_minutes:number; restaurant:{id:string;name:string}; items:Array<{dish_id:string;name:string;quantity:number;unit_price:number}>; events:Array<{status:string;created_at:string}>; created_at:string }
type ChatOption = { dish_id:string; name:string; price:number; restaurant:string; cuisine?:string; quantity?:number }
type FeaturedDish=Dish&{restaurantName:string;restaurantCuisine:string}
const cities=['Bengaluru','Mumbai','Delhi','Hyderabad','Chennai','Pune']
const cuisines=['South Indian','North Indian','Chinese','Biryani','Street Food','Healthy','Seafood','Desserts']
const photoIds={
  hero:'photo-1547592180-85f173990554',
  Indian:'photo-1585937421612-70a008356fbe',
  South:'photo-1601050690597-df0568f70950',
  Chinese:'photo-1563245372-f21724e3856d',
  Biryani:'photo-1589302168068-964664d93dc0',
  Street:'photo-1601050690117-94f5f6fa8bd7',
  Healthy:'photo-1512621776951-a57141f2eefd',
  Seafood:'photo-1519708227418-c8fd9a32b7a2',
  Desserts:'photo-1488477181946-6428a0291777',
}
function photoUrl(id:string){return `https://images.unsplash.com/${id}?auto=format&fit=crop&w=1000&q=85`}
function cuisinePhoto(cuisine?:string,dishName?:string){
  const dish=(dishName||'').toLowerCase()
  const normalized=(cuisine||'').toLowerCase()
  const key=/biryani|pulao/.test(dish)?'Biryani':/dosa|idli|uttapam|vada/.test(dish)?'South':/noodle|manchurian|dumpling|fried rice/.test(dish)?'Chinese':/salad|smoothie/.test(dish)?'Healthy':/fish|seafood|prawn/.test(dish)?'Seafood':/cake|dessert|ice cream|gulab jamun/.test(dish)?'Desserts':normalized.includes('south')?'South':normalized.includes('chinese')?'Chinese':normalized.includes('biryani')?'Biryani':normalized.includes('street')?'Street':normalized.includes('healthy')?'Healthy':normalized.includes('seafood')?'Seafood':normalized.includes('dessert')?'Desserts':'Indian'
  return photoUrl(photoIds[key as keyof typeof photoIds])
}
function Money({value}:{value:number}){return <>₹{Number(value||0).toLocaleString('en-IN')}</>}
function FoodImage({src,alt,className=''}:{src:string;alt:string;className?:string}){
  const [failed,setFailed]=useState(false)
  return <div className={`foodImage ${className}`} style={{backgroundImage:failed?'':`url("${src}")`}}>
    {!failed&&<img src={src} alt={alt} onError={()=>setFailed(true)}/>}
    {failed&&<span className="imageFallback"><UtensilsCrossed size={26}/><small>{alt}</small></span>}
  </div>
}
function Button({children,variant='primary',className='',...props}:{children:ReactNode;variant?:'primary'|'outline'|'quiet';className?:string;onClick?:()=>void;type?:'button'|'submit';disabled?:boolean}){
  return <button className={`button ${variant} ${className}`} {...props}>{children}</button>
}
function EmptyState({icon:Icon=ShoppingBag,title,body,action}:{icon?:typeof ShoppingBag;title:string;body:string;action?:ReactNode}){
  return <div className="emptyState"><span className="emptyIcon"><Icon size={22}/></span><h3>{title}</h3><p>{body}</p>{action}</div>
}
function Layout({children}:{children:ReactNode}){
  const [mobileOpen,setMobileOpen]=useState(false)
  const [profile,setProfile]=useState<{name?:string}|null>(null)
  const location=useLocation()
  const navigate=useNavigate()
  useEffect(()=>{if(token())api<{name:string}>('/api/auth/me').then(setProfile).catch(()=>setProfile(null))},[])
  const logout=()=>{localStorage.removeItem('twiggy_token');setProfile(null);navigate('/')}
  const links=[['Home','/'],['Explore restaurants','/restaurants'],['Chat with Genie','/chat'],['About','/about']]
  return <div className="siteShell">
    <header className="topbar">
      <Link to="/" className="wordmark" aria-label="Twiggy Genie home"><span className="logoMark"><Sparkles size={17}/></span><span>twiggy<span className="wordmarkAccent">genie</span></span></Link>
      <nav className={`mainNav ${mobileOpen?'isOpen':''}`} aria-label="Main navigation">
        {links.map(([label,path])=>{const active=path==='/'?location.pathname==='/':location.pathname===path||location.pathname.startsWith(`${path}/`);return <Link key={path} to={path} onClick={()=>setMobileOpen(false)} className={`mainNavLink ${path==='/chat'?'navChatLink':''}`} aria-current={active?'page':undefined}>{path==='/chat'&&<MessageCircle size={15}/>} {label}</Link>})}
        {token()&&<div className="mobileLinks"><Link className="ordersNavLink" to="/orders" aria-current={location.pathname==='/orders'||location.pathname.startsWith('/orders/')?'page':undefined}>My orders</Link><Link to="/profile">Preferences</Link><button onClick={logout}>Sign out</button></div>}
      </nav>
      <div className="topActions">
        {token()?<><Link className="navTextLink ordersNavLink" to="/orders" aria-current={location.pathname==='/orders'||location.pathname.startsWith('/orders/')?'page':undefined}>My orders</Link><Link className="navIcon" to="/profile" aria-label="Profile"><UserRound size={18}/></Link><Link className="navIcon cartNavIcon" to="/cart" aria-label="Cart"><ShoppingBag size={18}/></Link><button className="avatarButton" onClick={()=>navigate('/profile')} aria-label="Open profile">{profile?.name?.slice(0,1).toUpperCase()||'G'}</button></>:<><Link className="navTextLink" to="/login">Log in</Link><Link className="button primary navCta" to="/signup">Get started <ArrowRight size={15}/></Link></>}
      </div>
      <button className="mobileMenuButton" aria-label={mobileOpen?'Close menu':'Open menu'} onClick={()=>setMobileOpen(v=>!v)}>{mobileOpen?<X/>:<Menu/>}</button>
    </header>
    <main>{children}</main>
    <Footer/>
  </div>
}
function Footer(){
  return <footer className="footer">  <div className="footerMain"><div className="footerBrand"><Link to="/" className="wordmark"><span className="logoMark"><Sparkles size={16}/></span><span>twiggy<span className="wordmarkAccent">genie</span></span></Link><p>Your AI-powered food ordering companion. A better way to find your next favorite.</p></div><div><b>Discover</b><Link to="/restaurants">Restaurants</Link><Link to="/chat">Ask Genie</Link></div><div><b>Your account</b><Link to="/orders">Order history</Link><Link to="/profile">Preferences</Link><Link to="/settings">Settings</Link></div><div><b>Built for AI</b><Link to="/about">The MCP story</Link><a href={`${API_BASE_URL}/docs`} target="_blank" rel="noreferrer">Developer API <ArrowUpRight size={13}/></a></div></div><div className="footerBottom"><span>© 2026 Twiggy Genie</span><span>Good food, thoughtfully found.</span></div></footer>
}
function SectionHeading({eyebrow,title,link}:{eyebrow:string;title:string;link?:{label:string;to:string}}){
  return <div className="sectionHeading"><div><span className="eyebrow">{eyebrow}</span><h2>{title}</h2></div>{link&&<Link to={link.to} className="textLink">{link.label}<ArrowRight size={16}/></Link>}</div>
}
function RestaurantCard({restaurant}:{restaurant:Restaurant}){
  return <Link className="restaurantCard" to={`/restaurants/${restaurant.id}`}>
    <div className="restaurantPhoto"><FoodImage src={cuisinePhoto(restaurant.cuisine)} alt={restaurant.cuisine||'Restaurant dish'}/><span className={`openBadge ${restaurant.is_open?'':'closedBadge'}`}><i/>{restaurant.is_open?'Open now':'Closed'}</span><span className="cardArrow" aria-hidden="true"><ArrowUpRight size={17}/></span></div>
    <div className="restaurantInfo"><div className="restaurantTitle"><h3>{restaurant.name}</h3><span className="rating"><Star size={14} fill="currentColor"/>{restaurant.rating?.toFixed(1)||'—'}</span></div><p>{restaurant.cuisine} <span>·</span> {restaurant.city}</p><div className="restaurantFoot"><span><Clock3 size={14}/>25–40 min <small>est.</small></span><span aria-label="Starting menu price">{restaurant.starting_price!=null?<>From <Money value={restaurant.starting_price}/></>:'See menu prices'}</span></div></div>
  </Link>
}
function TrendingDishCard({dish}:{dish:FeaturedDish}){
  return <Link className="trendingDish" to={`/restaurants/${dish.restaurant_id}`}><FoodImage src={cuisinePhoto(dish.restaurantCuisine,dish.name)} alt={dish.name}/><div><span className="trendingRating"><Star size={12} fill="currentColor"/>{dish.rating?.toFixed(1)||'—'} rated</span><h3>{dish.name}</h3><p>{dish.restaurantName}</p><b><Money value={dish.price}/></b></div><ArrowUpRight size={17}/></Link>
}
function Home(){
  const [restaurants,setRestaurants]=useState<Restaurant[]>([])
  const [dishes,setDishes]=useState<FeaturedDish[]>([])
  const [q,setQ]=useState('')
  const [city,setCity]=useState('Bengaluru')
  const [loading,setLoading]=useState(true)
  const navigate=useNavigate()
  useEffect(()=>{setLoading(true);api<{items:Restaurant[]}>(`/api/restaurants?page_size=8&city=${encodeURIComponent(city)}`).then(async r=>{setRestaurants(r.items);const menus=await Promise.all(r.items.slice(0,4).map(async restaurant=>{try{return (await api<Dish[]>(`/api/restaurants/${restaurant.id}/menu`)).map(d=>({...d,restaurantName:restaurant.name,restaurantCuisine:restaurant.cuisine}))}catch{return []}}));setDishes(menus.flat().sort((a,b)=>(b.rating||0)-(a.rating||0)).slice(0,4))}).catch(()=>setRestaurants([])).finally(()=>setLoading(false))},[city])
  const categories=[['South Indian','South'],['Biryani','Biryani'],['Chinese','Chinese'],['Street Food','Street'],['Healthy','Healthy'],['Desserts','Desserts']]
  return <Layout>
    <section className="heroSection">
      <div className="heroCopy"><div className="heroKicker"><span className="liveDot"/> A smarter way to eat well</div><h1>Good food.<br/>Great choices.<br/><em>Powered by AI.</em></h1><p className="heroLead">Tell Twiggy Genie what you’re craving. Your AI companion finds food that fits your taste and budget, builds your cart, and makes ordering effortless.</p>
        <form className="heroSearch" onSubmit={e=>{e.preventDefault();navigate(`/restaurants?q=${encodeURIComponent(q)}&city=${encodeURIComponent(city)}`)}}>
          <Search size={19}/><input aria-label="Search dishes or restaurants" value={q} onChange={e=>setQ(e.target.value)} placeholder="Try “paneer tikka under ₹300”"/><span className="searchDivider"/>
          <label className="cityPicker"><MapPin size={15}/><select aria-label="Delivery city" value={city} onChange={e=>setCity(e.target.value)}>{cities.map(c=><option key={c}>{c}</option>)}</select><ChevronDown size={14}/></label><button type="submit" aria-label="Search"><ArrowRight size={18}/></button>
        </form><div className="heroLinks"><Link to="/chat"><Sparkles size={15}/> Chat with Genie</Link><span>·</span><Link to="/restaurants">Browse all restaurants</Link></div>
        <div className="heroSocial"><span className="heroSocialIcon"><ShieldCheck size={16}/></span><span>Real menus. <b>Your preferences, always considered.</b></span></div>
      </div>
      <div className="heroVisual"><FoodImage src={photoUrl(photoIds.hero)} alt="Freshly prepared colorful meal" className="heroPhoto"/><div className="heroPhotoShade"/><div className="photoCaption"><span className="captionIcon"><Sparkles size={15}/></span><div><b>A better kind of craving</b><small>Tell Genie what sounds good</small></div><ArrowUpRight size={17}/></div><div className="floatingReview"><span className="reviewStars">MADE FOR YOUR KIND OF HUNGRY</span><b>Delicious, minus the guesswork.</b><small>Real menus. Your preferences.</small></div></div>
    </section>
    <div className="trustStrip"><span><ShieldCheck size={16}/> Your dietary needs come first</span><i/><span><Store size={16}/> 120 real local restaurants</span><i/><span><Sparkles size={16}/> AI that helps you order</span></div>
    <section className="contentSection categorySection"><SectionHeading eyebrow="A LITTLE INSPIRATION" title="What sounds good?"/><div className="categoryRail">{categories.map(([name,key])=><Link key={name} to={`/restaurants?cuisine=${encodeURIComponent(name)}`} className="categoryCard"><FoodImage src={cuisinePhoto(name)} alt={name}/><span>{name}</span><ArrowUpRight size={15}/></Link>)}</div></section>
    <section className="contentSection featuredSection"><SectionHeading eyebrow="GOOD FOOD, CLOSE BY" title="Local favorites" link={{label:'Explore all',to:'/restaurants'}}/>
      {loading?<div className="restaurantGrid">{[1,2,3,4].map(n=><div className="skeletonCard" key={n}/>)}</div>:restaurants.length?<div className="restaurantGrid">{restaurants.slice(0,4).map(r=><RestaurantCard restaurant={r} key={r.id}/>)}</div>:<EmptyState icon={Store} title="Restaurants are taking a breather" body="We couldn't load the restaurant list. Try refreshing the page."/>}
    </section>
    {dishes.length>0&&<section className="contentSection trendingSection"><SectionHeading eyebrow="REAL DISHES, LOCAL MENUS" title="A few worth a closer look."/><div className="trendingGrid">{dishes.map(d=><TrendingDishCard dish={d} key={d.id}/>)}</div></section>}
    <section className="popularSection"><div className="popularCopy"><span className="eyebrow">THE GENIE WAY</span><h2>Less scrolling.<br/>More <em>“that’s the one.”</em></h2><p>Tell Genie what you're in the mood for. It searches real menus and respects your dietary preferences, so good choices feel effortless.</p><Link className="button primary" to="/chat">Meet your food companion <ArrowRight size={16}/></Link></div><FoodImage src={cuisinePhoto('South Indian')} alt="Fresh Indian food ready to enjoy" className="popularPhoto"/></section>
    <section className="contentSection stepsSection"><SectionHeading eyebrow="THOUGHTFULLY SIMPLE" title="From craving to confirmed."/><div className="stepsGrid"><div><span>01</span><Search/><h3>Say what sounds good</h3><p>Search naturally or tell Genie what you're craving, including budget and dietary needs.</p></div><div><span>02</span><Compass/><h3>Find your perfect match</h3><p>Explore real restaurant menus with your preferences always in mind.</p></div><div><span>03</span><ShoppingBag/><h3>Review, then enjoy</h3><p>See your full order before you confirm. Genie never orders without your say-so.</p></div></div></section>
    <section className="mcpBanner"><span className="mcpIcon"><Bot/></span><div><span className="eyebrow">OPEN BY DESIGN</span><h2>Your food choices, wherever you chat.</h2><p>Twiggy Genie uses the Model Context Protocol so compatible AI assistants can search menus and manage orders with your permission.</p></div><Link to="/about" className="textLink">How it works <ArrowRight size={16}/></Link></section>
    <section className="ctaSection"><div><span className="eyebrow">YOUR NEXT FAVORITE IS OUT THERE</span><h2>Let’s find something<br/>delicious.</h2><p>Start with a craving. Genie will take it from there.</p><Link to="/chat" className="button ctaButton">Start a conversation <ArrowRight size={16}/></Link></div><span className="ctaSparkle"><Sparkles size={66}/></span></section>
  </Layout>
}
function AuthPage({mode}:{mode:'login'|'signup'}){
  const [name,setName]=useState('');const [email,setEmail]=useState('');const [password,setPassword]=useState('');const [city,setCity]=useState('Bengaluru');const [error,setError]=useState('');const [loading,setLoading]=useState(false)
  const navigate=useNavigate()
  async function submit(e:FormEvent){e.preventDefault();setError('');setLoading(true);try{const res=await api<{access_token:string}>('/api/auth/'+mode,{method:'POST',body:JSON.stringify(mode==='signup'?{name,email,password,city}:{email,password})});localStorage.setItem('twiggy_token',res.access_token);navigate(mode==='signup'?'/onboarding':'/')}catch(err){setError((err as Error).message)}finally{setLoading(false)}}
  return <Layout><section className="authPage"><div className="authArtwork"><FoodImage src={cuisinePhoto('Healthy')} alt="A vibrant bowl of fresh food"/><div className="authPhotoNote"><Sparkles size={17}/><span>Good food should feel good.</span></div></div><form className="authForm" onSubmit={submit}><Link to="/" className="backLink"><ArrowLeft size={15}/> Back home</Link><span className="eyebrow">{mode==='signup'?'YOUR TABLE IS WAITING':'GOOD TO SEE YOU'}</span><h1>{mode==='signup'?'Meet your food companion.':'Welcome back.'}</h1><p>{mode==='signup'?'Create an account for thoughtful picks and easier ordering.':'Sign in to pick up where your cravings left off.'}</p>{mode==='signup'&&<label>Your name<input autoComplete="name" value={name} onChange={e=>setName(e.target.value)} minLength={2} required placeholder="Alex Morgan"/></label>}<label>Email address<input type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} required placeholder="you@example.com"/></label><label>Password<input type="password" autoComplete={mode==='signup'?'new-password':'current-password'} value={password} onChange={e=>setPassword(e.target.value)} minLength={8} required placeholder="At least 8 characters"/></label>{mode==='signup'&&<label>Your city<select value={city} onChange={e=>setCity(e.target.value)}>{cities.map(c=><option key={c}>{c}</option>)}</select></label>}{error&&<div className="formError" role="alert">{error}</div>}<Button type="submit" disabled={loading}>{loading?'Just a moment…':mode==='signup'?'Create my account':'Log in'} <ArrowRight size={16}/></Button><p className="authSwitch">{mode==='signup'?<>Already have an account? <Link to="/login">Log in</Link></>:<>New to Twiggy Genie? <Link to="/signup">Create an account</Link></>}</p><small className="authSafe"><ShieldCheck size={14}/> Your details stay safe and private.</small></form></section></Layout>
}
function Protected({children}:{children:ReactNode}){return token()?<>{children}</>:<Navigate to="/login" replace/>}
function RestaurantList(){
  const location=useLocation()
  const params=new URLSearchParams(location.search)
  const [items,setItems]=useState<Restaurant[]>([]);const [total,setTotal]=useState(0);const [page,setPage]=useState(1);const [q,setQ]=useState(params.get('q')||'');const [city,setCity]=useState(params.get('city')||'');const [cuisine,setCuisine]=useState(params.get('cuisine')||'');const [openOnly,setOpenOnly]=useState(false);const [minRating,setMinRating]=useState('');const [maxPrice,setMaxPrice]=useState('');const [dietFilter,setDietFilter]=useState('');const [allergenFilter,setAllergenFilter]=useState<string[]>([]);const [sort,setSort]=useState('rating');const [loading,setLoading]=useState(true);const [error,setError]=useState('')
  async function load(e?:FormEvent,requestedPage=page,overrides?:{cuisine?:string}){e?.preventDefault();setLoading(true);setError('');try{
    const qs=new URLSearchParams({page:String(requestedPage),page_size:'24'});if(q)qs.set('q',q);if(city)qs.set('city',city);const selectedCuisine=overrides?.cuisine??cuisine;if(selectedCuisine)qs.set('cuisine',selectedCuisine);if(openOnly)qs.set('open_only','true');if(minRating)qs.set('rating',minRating)
    const result=await api<{items:Restaurant[];total:number}>(`/api/restaurants?${qs}`);let results=result.items
    if((maxPrice||dietFilter||allergenFilter.length)&&token()){
      const dishParams=new URLSearchParams();if(city)dishParams.set('city',city);if(selectedCuisine)dishParams.set('cuisine',selectedCuisine);if(q)dishParams.set('q',q);if(maxPrice)dishParams.set('max_price',maxPrice);if(minRating)dishParams.set('rating',minRating);if(openOnly)dishParams.set('open_only','true');if(dietFilter==='veg'||dietFilter==='jain')dishParams.set('veg','true')
      const dishes=await api<Dish[]>(`/api/search?${dishParams}`)
      const matchingIds=new Set(dishes.filter(d=>(dietFilter!=='nonveg'||d.veg_type==='nonveg')&&(dietFilter!=='jain'||d.jain_friendly)&&!allergenFilter.some(allergen=>(d.allergens||[]).map(a=>a.toLowerCase()).includes(allergen))).map(d=>d.restaurant_id))
      results=results.filter(r=>matchingIds.has(r.id))
    }else if(maxPrice||dietFilter||allergenFilter.length){setError('Sign in to filter dishes by budget and dietary preferences.');results=[]}
    if(sort==='name')results=[...results].sort((a,b)=>a.name.localeCompare(b.name))
    setItems(results);setTotal((maxPrice||dietFilter||allergenFilter.length)&&!token()?0:result.total)
  }catch(err){setError((err as Error).message)}finally{setLoading(false)}}
  useEffect(()=>{void load(undefined,1)},[])
  async function chooseCuisine(value:string){const next=value===cuisine?'':value;setCuisine(next);setPage(1);await load(undefined,1,{cuisine:next})}
  function changePage(next:number){setPage(next);void load(undefined,next)}
  return <Layout><section className="exploreHeader"><div><span className="eyebrow">THE GOOD STUFF, NEARBY</span><h1>Find your next favorite.</h1><p>Real restaurants. Thoughtful recommendations. Something for every craving.</p></div><div className="exploreMapNote"><MapPin size={16}/><span>Showing restaurants in</span><b>{city||'all cities'}</b></div></section>
    <section className="exploreBody"><aside className="filterPanel"><div className="filterTitle"><SlidersHorizontal size={17}/><h3>Refine your search</h3><button className="plainButton" onClick={()=>{setQ('');setCity('');setCuisine('');setOpenOnly(false);setMinRating('');setMaxPrice('');setDietFilter('');setAllergenFilter([]);setPage(1);window.setTimeout(()=>void load(undefined,1,{cuisine:''}),0)}}>Reset</button></div><label className="filterLabel">DELIVERY CITY<select value={city} onChange={e=>setCity(e.target.value)}><option value="">All cities</option>{cities.map(c=><option key={c}>{c}</option>)}</select></label><div className="filterLabel"><span>CUISINE</span><div className="filterPills">{cuisines.map(c=><button className={cuisine===c?'selected':''} key={c} onClick={()=>void chooseCuisine(c)}>{c}</button>)}</div></div><label className="filterLabel">DIETARY FILTER<select value={dietFilter} onChange={e=>setDietFilter(e.target.value)}><option value="">Any (use profile)</option><option value="veg">Vegetarian dishes</option><option value="jain">Jain-friendly dishes</option><option value="nonveg">Non-vegetarian dishes</option></select></label><label className="filterLabel">MAX DISH PRICE · ₹<input className="filterPriceInput" type="number" min="1" max="10000" placeholder="Any budget" value={maxPrice} onChange={e=>setMaxPrice(e.target.value)}/></label><div className="filterLabel"><span>HIDE ALLERGENS</span><div className="filterPills">{['peanut','dairy','gluten','soy','egg','shellfish'].map(allergen=><button aria-pressed={allergenFilter.includes(allergen)} className={allergenFilter.includes(allergen)?'selected':''} key={allergen} onClick={()=>setAllergenFilter(a=>a.includes(allergen)?a.filter(x=>x!==allergen):[...a,allergen])}>{allergen}</button>)}</div></div><label className="filterLabel">MINIMUM RATING<select value={minRating} onChange={e=>setMinRating(e.target.value)}><option value="">Any rating</option><option value="4.5">4.5 and up</option><option value="4">4.0 and up</option><option value="3.5">3.5 and up</option></select></label><label className="toggleRow"><span><b>Open right now</b><small>Only currently open kitchens</small></span><input type="checkbox" checked={openOnly} onChange={e=>setOpenOnly(e.target.checked)}/></label><Button className="filterApply" onClick={()=>void load(undefined,1)}>Show restaurants <ArrowRight size={15}/></Button><p className="filterNote"><ShieldCheck size={14}/> Dietary filters use your signed-in profile and the actual dish ingredients.</p></aside>
      <div className="resultsPanel"><form className="resultsSearch" onSubmit={e=>{setPage(1);void load(e,1)}}><Search size={19}/><input value={q} onChange={e=>setQ(e.target.value)} placeholder="Search restaurants or cuisine"/><Button type="submit">Search</Button></form><div className="resultsMeta"><span>{loading?'Finding good food…':`${total} restaurants to explore`}</span><label>Sort by <select value={sort} onChange={e=>{setSort(e.target.value);if(e.target.value==='name')setItems(v=>[...v].sort((a,b)=>a.name.localeCompare(b.name)));else void load()}}><option value="rating">Recommended</option><option value="name">Name</option></select></label></div>{error&&<div className="formError" role="alert">{error}{error.startsWith('Sign in')&&<> <Link to="/login">Log in</Link></>}</div>}{loading?<div className="restaurantGrid">{[1,2,3,4,5,6].map(n=><div className="skeletonCard" key={n}/>)}</div>:items.length?<div className="restaurantGrid">{items.map(r=><RestaurantCard restaurant={r} key={r.id}/>)}</div>:<EmptyState icon={Search} title="No matches just yet" body="Try another cuisine or loosen a filter to discover more places." action={<Button variant="outline" onClick={()=>{setCuisine('');setQ('');setMaxPrice('');setDietFilter('');setAllergenFilter([]);setPage(1);void load(undefined,1,{cuisine:''})}}>Clear search</Button>}/>}<div className="pagination"><button disabled={page<=1||loading} onClick={()=>changePage(page-1)}><ArrowLeft size={14}/> Previous</button><span>Page {page} of {Math.max(1,Math.ceil(total/24))}</span><button disabled={page>=Math.ceil(total/24)||loading} onClick={()=>changePage(page+1)}>Next <ArrowRight size={14}/></button></div></div></section>
  </Layout>
}
function RestaurantDetail(){
  const {id}=useParams();const [restaurant,setRestaurant]=useState<Restaurant|null>(null);const [menu,setMenu]=useState<Dish[]>([]);const [error,setError]=useState('');const [added,setAdded]=useState('');const [category,setCategory]=useState('All')
  useEffect(()=>{Promise.all([api<Restaurant>(`/api/restaurants/${id}`),api<Dish[]>(`/api/restaurants/${id}/menu`)]).then(([r,m])=>{setRestaurant(r);setMenu(m)}).catch(e=>setError((e as Error).message))},[id])
  async function add(dishId:string){if(!token()){window.location.href='/login';return}try{await api('/api/cart/items',{method:'POST',body:JSON.stringify({dish_id:dishId,quantity:1})});setAdded(dishId);window.setTimeout(()=>setAdded(''),1700)}catch(e){setError((e as Error).message)}}
  const filtered=category==='All'?menu:category==='Veg'?menu.filter(d=>d.veg_type==='veg'):category==='Jain-friendly'?menu.filter(d=>d.jain_friendly):menu.filter(d=>d.veg_type!=='veg')
  return <Layout>{restaurant?<><div className="restaurantCover"><FoodImage src={cuisinePhoto(restaurant.cuisine)} alt={`${restaurant.cuisine} food`} className="coverPhoto"/><div className="coverOverlay"/><div className="coverContent"><Link to="/restaurants" className="coverBack"><ArrowLeft size={15}/> All restaurants</Link><span className={`openBadge ${restaurant.is_open?'':'closedBadge'}`}><i/>{restaurant.is_open?'Open now':'Closed'}</span><h1>{restaurant.name}</h1><p>{restaurant.cuisine} <span>·</span> {restaurant.city}</p><div className="coverFacts"><span><Star size={15} fill="currentColor"/>{restaurant.rating?.toFixed(1)||'—'}</span><span><Clock3 size={15}/>25–40 min estimated</span><span>{'₹'.repeat(restaurant.price_band||1)} per person</span></div></div></div><section className="menuSection"><div className="menuIntro"><div><span className="eyebrow">FRESH FROM THE KITCHEN</span><h2>Explore the menu</h2><p>Prices and ingredients shown are from the restaurant menu.</p></div><Link to="/cart" className="button outline"><ShoppingBag size={16}/> View cart <ArrowRight size={15}/></Link></div>{error&&<div className="formError">{error}</div>}<div className="menuTabs" role="tablist">{['All','Veg','Jain-friendly','Non-veg'].map(c=><button role="tab" aria-selected={category===c} className={category===c?'active':''} onClick={()=>setCategory(c)} key={c}>{c}</button>)}</div><div className="dishGrid">{filtered.map(d=><article className="dishCard" key={d.id}><FoodImage src={cuisinePhoto(restaurant.cuisine,d.name)} alt={d.name}/><div className="dishContent"><div className="dishTitle"><h3>{d.name}</h3><span className={`dietDot ${d.veg_type==='veg'?'vegDot':'nonVegDot'}`} title={d.veg_type}>{d.veg_type==='veg'?'V':d.veg_type==='egg'?'E':'N'}</span></div><p className="dishPrice"><Money value={d.price}/>{d.rating&&<span><Star size={12} fill="currentColor"/>{d.rating.toFixed(1)}</span>}</p><div className="dishDetails">{d.jain_friendly&&<span><Leaf size={12}/> Jain-friendly</span>}{d.spice_level>0&&<span>{'🌶'.repeat(Math.min(d.spice_level,3))}</span>}<span><Clock3 size={12}/>{d.prep_minutes} min prep</span></div>{d.allergens?.length>0&&<small className="allergenLine">Contains: {d.allergens.map(a=>a.replaceAll('_',' ')).join(', ')}</small>}<button className={`dishAdd ${added===d.id?'added':''}`} disabled={!restaurant.is_open} onClick={()=>void add(d.id)}>{added===d.id?<><Check size={14}/> Added</>:restaurant.is_open?<><Plus size={14}/> Add to cart</>:'Currently closed'}</button></div></article>)}</div></section></>:<div className="loadingPage">{error||'Loading restaurant…'}</div>}</Layout>
}
function CartPage(){
  const [cart,setCart]=useState<Cart|null>(null);const [error,setError]=useState('')
  async function load(){try{setCart(await api<Cart>('/api/cart'))}catch(e){setError((e as Error).message)}}
  useEffect(()=>{void load()},[])
  async function change(id:string,quantity:number){try{setCart(await api<Cart>(`/api/cart/items/${id}`,{method:'PATCH',body:JSON.stringify({quantity})}));setError('')}catch(e){setError((e as Error).message)}}
  async function remove(id:string){try{setCart(await api<Cart>(`/api/cart/items/${id}`,{method:'DELETE'}));setError('')}catch(e){setError((e as Error).message)}}
  return <Layout><section className="pageTitle"><span className="eyebrow">YOUR GOOD STUFF</span><h1>Your cart</h1><p>Take one last look. Good things are close.</p></section><Protected><section className="shoppingLayout"><div className="shoppingItems">{error&&<div className="formError">{error}</div>}{cart?.items.length?cart.items.map(item=><article className="shoppingItem" key={item.id}><FoodImage src={cuisinePhoto(item.cuisine||cart.restaurant?.cuisine,item.name)} alt={item.name}/><div className="shoppingItemInfo"><span className="eyebrow">{item.restaurant_name||cart.restaurant?.name||'READY WHEN YOU ARE'}</span><h3>{item.name}</h3><span><Money value={item.price}/> each</span><div className="quantityControl"><button aria-label="Decrease quantity" onClick={()=>void change(item.id,Math.max(1,item.quantity-1))}><Minus size={14}/></button><b>{item.quantity}</b><button aria-label="Increase quantity" onClick={()=>void change(item.id,item.quantity+1)}><Plus size={14}/></button></div></div><div className="itemTrailing"><b><Money value={item.line_total}/></b><button className="removeButton" onClick={()=>void remove(item.id)}><Trash2 size={15}/> Remove</button></div></article>):<EmptyState title="Your cart is taking a little break" body="Browse local menus and add something that sounds delicious." action={<Link className="button primary" to="/restaurants">Explore restaurants <ArrowRight size={15}/></Link>}/>}<Link className="continueLink" to="/restaurants"><ArrowLeft size={15}/> Keep exploring</Link></div>{cart?.items.length? <aside className="orderSummary"><span className="eyebrow">THE NUMBERS</span><h2>Order summary</h2><div><span>Subtotal</span><b><Money value={cart.subtotal}/></b></div><div><span>Delivery fee</span><b><Money value={cart.delivery_fee}/></b></div><div className="summaryTotal"><span>Total</span><b><Money value={cart.total}/></b></div><p className="summaryHint"><ShieldCheck size={15}/> Your dietary preferences are checked again before checkout.</p><Link className="button primary fullButton" to="/checkout">Continue to checkout <ArrowRight size={16}/></Link></aside>:null}</section></Protected></Layout>
}
type ChatPreview={confirmation_id:string;expires_in_seconds:number;restaurant?:{id:string;name:string;city?:string;cuisine?:string}|null;estimated_delivery_minutes?:number;summary:Cart}
type ChatMessage={role:'user'|'assistant';text:string;trace?:Array<{tool:string;status?:string;result_count?:number}>;options?:ChatOption[];preview?:ChatPreview;order?:{order_id:string;status:string;total:number;estimated_delivery_minutes:number}}
function parseOrderRequest(message:string):{query:string;quantity:number;quantitySpecified:boolean}|null{
  let phrase=message.trim().replace(/^(?:please[,\s]+)?/i,'')
  phrase=phrase.replace(/^(?:i|we)\s+(?:want|need|would like|would love)\s+to\s+/i,'')
  phrase=phrase.replace(/^(?:can|could|would)\s+i\s+/i,'')
  const match=phrase.match(/\b(?:order|add|put|buy|get|have)\s+(?:me\s+)?(?:(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten)\s+)?(.+?)(?:\s+(?:to|in)\s+(?:my\s+)?cart|\s+please|\s+now)?[.!?]*$/i)
  if(!match)return null
  const amounts:Record<string,number>={a:1,an:1,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10}
  const quantity=match[1]?(amounts[match[1].toLowerCase()]??Number(match[1])):1
  let query=match[2].trim().replace(/^(?:(?:some|a|an|the)\s+)+/i,'').replace(/^(?:plate|portion|serving)\s+of\s+/i,'').replace(/\s+(?:for me|for dinner|tonight|today)$/i,'').replace(/[.!?]+$/,'').trim()
  const words=query.split(/\s+/)
  const last=words[words.length-1]
  if(last&&/ies$/i.test(last))words[words.length-1]=last.replace(/ies$/i,'y')
  else if(last&&/s$/i.test(last)&&!/ss$/i.test(last))words[words.length-1]=last.slice(0,-1)
  query=words.join(' ')
  return query?{query,quantity,quantitySpecified:Boolean(match[1])}:null
}
function renderChatText(text:string){
  return text.split(/\n/).map((line,li)=>{
    const parts=line.split(/(\*\*[^*]+\*\*)/g)
    return <span key={li} style={{display:'block',minHeight:line.trim()?undefined:'8px'}}>
      {parts.map((part,pi)=>part.startsWith('**')&&part.endsWith('**')&&part.length>4
        ?<strong key={pi}>{part.slice(2,-2)}</strong>
        :<span key={pi}>{part}</span>)}
    </span>
  })
}
function isOrderConfirmation(message:string){
  const answer=message.toLowerCase().replace(/[,.!?]/g,' ').replace(/\s+/g,' ').trim()
  return /^(?:yes|yeah|yep|sure|confirm(?: my)? order|confirm|place it|go ahead|do it)(?:\s+(?:please|now|and|place|the|order|confirm))*$/.test(answer)
}
async function invokeMcp<T>(name:string,args:Record<string,unknown>={}):Promise<T>{
  const response=await api<{result?:{structuredContent?:T};error?:{message:string}}>('/mcp',{method:'POST',body:JSON.stringify({jsonrpc:'2.0',id:crypto.randomUUID(),method:'tools/call',params:{name,arguments:args}})})
  if(response.error)throw new Error(response.error.message)
  if(response.result?.structuredContent===undefined)throw new Error(`The ${name} tool returned no result`)
  return response.result.structuredContent
}
const promptIdeas=['Find vegetarian food under ₹300','Kuch spicy veg under ₹300 batao, no peanuts','Find Jain-friendly dishes','Order two masala dosas','Track my latest order']
function ChatPage(){
  type SavedConversation={id:string;title:string;messages:ChatMessage[];updatedAt:number;interactionId?:string}
  const [history,setHistory]=useState<SavedConversation[]>(()=>{try{return JSON.parse(localStorage.getItem('twiggy_chats')||'[]') as SavedConversation[]}catch{return []}})
  const [activeConversation,setActiveConversation]=useState(()=>localStorage.getItem('twiggy_active_chat')||'')
  const [messages,setMessages]=useState<ChatMessage[]>(()=>history.find(c=>c.id===localStorage.getItem('twiggy_active_chat'))?.messages||[])
  const [interactionId,setInteractionId]=useState<string|undefined>(()=>history.find(c=>c.id===localStorage.getItem('twiggy_active_chat'))?.interactionId)
  const [aiStatus,setAiStatus]=useState<{provider?:string;model?:string}|null>(null)
  const [mealContext,setMealContext]=useState<{meal_slot?:string;time_ist?:string;suggestion_hint?:string}|null>(null)
  const [listening,setListening]=useState(false)
  const [voiceOut,setVoiceOut]=useState(false)
  const [text,setText]=useState('');const [loading,setLoading]=useState(false);const [cart,setCart]=useState<Cart|null>(null);const [historyOpen,setHistoryOpen]=useState(true);const [traceOpen,setTraceOpen]=useState<Record<number,boolean>>({});const [pendingPreview,setPendingPreview]=useState<ChatPreview|null>(()=>{const active=localStorage.getItem('twiggy_active_chat');return history.find(c=>c.id===active)?.messages.slice().reverse().find(m=>m.preview)?.preview||null});const [largeConfirm,setLargeConfirm]=useState('')
  const [endNode,setEndNode]=useState<HTMLDivElement|null>(null)
  const speechSupported=typeof window!=='undefined'&&('SpeechRecognition' in window||'webkitSpeechRecognition' in window)
  async function refreshCart(){try{setCart(await api<Cart>('/api/cart'))}catch{setCart(null)}}
  function speakReply(reply:string){
    if(!voiceOut||typeof window==='undefined'||!('speechSynthesis' in window))return
    try{window.speechSynthesis.cancel();const utter=new SpeechSynthesisUtterance(reply.slice(0,500));utter.lang='en-IN';window.speechSynthesis.speak(utter)}catch{}
  }
  function startVoiceInput(){
    if(!speechSupported||loading)return
    const Ctor=(window as any).SpeechRecognition||(window as any).webkitSpeechRecognition
    if(!Ctor)return
    const rec=new Ctor()
    rec.lang='en-IN'
    rec.interimResults=false
    rec.maxAlternatives=1
    setListening(true)
    rec.onresult=(ev:any)=>{const spoken=ev?.results?.[0]?.[0]?.transcript?.trim();if(spoken){setText(spoken);void send(undefined,spoken)}}
    rec.onerror=()=>setListening(false)
    rec.onend=()=>setListening(false)
    try{rec.start()}catch{setListening(false)}
  }
  useEffect(()=>{void refreshCart();api<{ai?:{provider?:string;model?:string};meal_context?:{meal_slot?:string;time_ist?:string;suggestion_hint?:string}}>('/api/health').then(r=>{setAiStatus(r.ai||null);setMealContext(r.meal_context||null)}).catch(()=>null)},[])
  const activeOrderId=messages.slice().reverse().find(m=>m.order&&!['DELIVERED','CANCELLED'].includes(m.order.status))?.order?.order_id
  useEffect(()=>{
    if(!activeOrderId)return
    const auth=token()
    if(!auth)return
    let active=true
    fetch(`${API_BASE_URL}/api/orders/${activeOrderId}/stream`,{headers:{Authorization:`Bearer ${auth}`,Accept:'text/event-stream'}})
      .then(async response=>{
        if(!response.ok||!response.body)return
        const reader=response.body.getReader()
        const decoder=new TextDecoder()
        let buffer=''
        while(active){
          const {done,value}=await reader.read()
          if(done)break
          buffer+=decoder.decode(value,{stream:true})
          const lines=buffer.split('\n')
          buffer=lines.pop()||''
          for(const line of lines){
            if(line.startsWith('data: ')){
              const nextStatus=line.slice(6).trim()
              if(nextStatus&&nextStatus!=='complete'){
                setMessages(prev=>prev.map(m=>m.order?.order_id===activeOrderId?{...m,order:{...m.order,status:nextStatus}}:m))
              }
            }
          }
        }
      })
      .catch(()=>{})
    return()=>{active=false}
  },[activeOrderId])
  useEffect(()=>{endNode?.scrollIntoView({behavior:'smooth',block:'end'})},[messages,loading,endNode])
  useEffect(()=>{localStorage.setItem('twiggy_chats',JSON.stringify(history))},[history])
  useEffect(()=>{if(activeConversation)localStorage.setItem('twiggy_active_chat',activeConversation);else localStorage.removeItem('twiggy_active_chat')},[activeConversation])
  useEffect(()=>{
    if(!activeConversation||!messages.length)return
    const title=messages.find(m=>m.role==='user')?.text.slice(0,42)||'New conversation'
    setHistory(prev=>[{id:activeConversation,title,messages,updatedAt:Date.now(),interactionId},...prev.filter(c=>c.id!==activeConversation)].slice(0,20))
  },[messages,activeConversation,interactionId])
  function openConversation(conversation:SavedConversation){setActiveConversation(conversation.id);setMessages(conversation.messages);setInteractionId(conversation.interactionId);setPendingPreview(conversation.messages.slice().reverse().find(m=>m.preview)?.preview||null);setLargeConfirm('');setTraceOpen({})}
  async function addRecommendation(option:ChatOption){
    const quantity=option.quantity||1
    try{const result=await invokeMcp<Cart>('add_to_cart',{dish_id:option.dish_id,quantity});setCart(result);setPendingPreview(null);setLargeConfirm('');setMessages(m=>[...m,{role:'assistant',text:`Added ${quantity} × ${option.name} from ${option.restaurant} to your cart. Click Review order whenever you are ready to preview and confirm.`,trace:[{tool:'add_to_cart',status:'completed'}]}])}
    catch(e){setMessages(m=>[...m,{role:'assistant',text:(e as Error).message,trace:[{tool:'add_to_cart',status:'failed'}]}])}
  }
  async function reviewOrderDirectly(){
    if(loading)return
    const conversationId=activeConversation||crypto.randomUUID()
    setActiveConversation(conversationId)
    setLoading(true)
    try{
      const latestCart=await api<Cart>('/api/cart')
      setCart(latestCart)
      if(!latestCart.items.length){
        setMessages(m=>[...m,{role:'assistant',text:'Your cart is empty right now. Ask me for a dish (for example, “order chicken biryani”) and I will show you available restaurants to choose from.',trace:[{tool:'view_cart',status:'succeeded',result_count:0}]}])
        return
      }
      const preview=await invokeMcp<ChatPreview>('preview_order')
      setPendingPreview(preview)
      setLargeConfirm('')
      const fromText=preview.restaurant?.name?` from **${preview.restaurant.name}**`:''
      setMessages(m=>[...m,{role:'assistant',text:`Here is your order preview${fromText}. Please review and click **Confirm and place order** below.`,trace:[{tool:'preview_order',status:'succeeded'}],preview}])
    }catch(e){
      setMessages(m=>[...m,{role:'assistant',text:(e as Error).message,trace:[{tool:'preview_order',status:'failed'}]}])
    }finally{
      setLoading(false)
    }
  }
  async function confirmPreview(preview:ChatPreview){
    if(preview.summary.total>2000&&largeConfirm!==preview.confirmation_id){setLargeConfirm(preview.confirmation_id);setMessages(m=>[...m,{role:'assistant',text:`This order is over ₹2,000. Please confirm once more to place it.`,trace:[{tool:'place_order',status:'awaiting additional confirmation'}]}]);return}
    setLoading(true)
    try{const placed=await invokeMcp<{id?:string;order_id?:string;status:string;total:number;estimated_delivery_minutes:number}>('place_order',{confirmation_id:preview.confirmation_id});const orderId=placed.order_id||placed.id;if(!orderId)throw new Error('The place_order tool did not return an order ID');setPendingPreview(null);setLargeConfirm('');setMessages(m=>[...m,{role:'assistant',text:'Your order is confirmed. Here are the tracking details:',trace:[{tool:'place_order',status:'completed'}],order:{order_id:orderId,status:placed.status,total:placed.total,estimated_delivery_minutes:placed.estimated_delivery_minutes}}]);await refreshCart()}
    catch(e){setMessages(m=>[...m,{role:'assistant',text:(e as Error).message,trace:[{tool:'place_order',status:'failed'}]}])}
    finally{setLoading(false)}
  }
  async function send(e?:FormEvent,prompt?:string){
    e?.preventDefault();const message=(prompt??text).trim();if(!message||loading)return
    const conversationId=activeConversation||crypto.randomUUID()
    setActiveConversation(conversationId);setText('');setMessages(m=>[...m,{role:'user',text:message}]);setLoading(true)
    try{
      if(pendingPreview&&isOrderConfirmation(message)){await confirmPreview(pendingPreview);return}
      const auth=token()
      const streamRes=await fetch(`${API_BASE_URL}/api/chat/stream`,{
        method:'POST',
        headers:{'Content-Type':'application/json',Accept:'text/event-stream',...(auth?{Authorization:`Bearer ${auth}`}:{})},
        body:JSON.stringify({message,previous_interaction_id:interactionId}),
      })
      if(streamRes.ok&&streamRes.body){
        const placeholderIndex=messages.length+1
        let streamedText=''
        let streamedTrace:NonNullable<ChatMessage['trace']>=[]
        let gotFinal=false
        setMessages(m=>[...m,{role:'assistant',text:'',trace:[]}])
        const reader=streamRes.body.getReader()
        const decoder=new TextDecoder()
        let buffer=''
        const processBlocks=async(rawBlocks:string[])=>{
          for(const block of rawBlocks){
            const eventMatch=block.match(/^event:\s*(.+)$/m)
            const dataMatch=block.match(/^data:\s*(.+)$/m)
            if(!eventMatch||!dataMatch)continue
            const evName=eventMatch[1].trim()
            let data:any
            try{data=JSON.parse(dataMatch[1])}catch{continue}
            if(evName==='tool'){
              const existingIdx=streamedTrace.findIndex(t=>t.tool===data.tool&&t.status==='running')
              if(existingIdx>=0)streamedTrace[existingIdx]=data
              else streamedTrace=[...streamedTrace,data]
              const snapshot=[...streamedTrace]
              setMessages(prev=>prev.map((msg,idx)=>idx===placeholderIndex?{...msg,trace:snapshot}:msg))
            }else if(evName==='cart'){
              setCart(data)
              setPendingPreview(null)
              setLargeConfirm('')
            }else if(evName==='delta'&&typeof data.text==='string'){
              streamedText+=data.text
              const txt=streamedText
              setMessages(prev=>prev.map((msg,idx)=>idx===placeholderIndex?{...msg,text:txt}:msg))
            }else if(evName==='final'){
              gotFinal=true
              if(data.interaction_id)setInteractionId(data.interaction_id)
              if(data.provider)setAiStatus({provider:data.provider,model:data.model})
              if(data.preview){setPendingPreview(data.preview);setLargeConfirm('')}
              else if(data.cart){setPendingPreview(null);setLargeConfirm('')}
              setMessages(prev=>prev.map((msg,idx)=>idx===placeholderIndex?{role:'assistant',text:data.reply||streamedText,trace:data.tool_calls||streamedTrace,options:data.options,preview:data.preview,order:data.order}:msg))
              if(data.cart)setCart(data.cart);else await refreshCart()
              speakReply(data.reply||streamedText)
            }
          }
        }
        while(true){
          const {done,value}=await reader.read()
          if(done){
            if(buffer.trim())await processBlocks(buffer.split(/\r?\n\r?\n/))
            break
          }
          buffer+=decoder.decode(value,{stream:true})
          const blocks=buffer.split(/\r?\n\r?\n/)
          buffer=blocks.pop()||''
          await processBlocks(blocks)
        }
        if(gotFinal)return
        setMessages(prev=>prev.filter((_,idx)=>idx!==placeholderIndex))
      }
      const res=await api<{reply:string;tool_calls?:ChatMessage['trace'];options?:ChatOption[];cart?:Cart;preview?:ChatPreview;order?:ChatMessage['order'];interaction_id?:string;provider?:string;model?:string}>('/api/chat',{method:'POST',body:JSON.stringify({message,previous_interaction_id:interactionId})})
      if(res.interaction_id)setInteractionId(res.interaction_id)
      if(res.provider)setAiStatus({provider:res.provider,model:res.model})
      if(res.preview){setPendingPreview(res.preview);setLargeConfirm('')}
      else if(res.cart){setPendingPreview(null);setLargeConfirm('')}
      setMessages(m=>[...m,{role:'assistant',text:res.reply,trace:res.tool_calls,options:res.options,preview:res.preview,order:res.order}])
      if(res.cart)setCart(res.cart);else await refreshCart()
      speakReply(res.reply)
    }
    catch(err){setMessages(m=>[...m,{role:'assistant',text:(err as Error).message}])}finally{setLoading(false)}
  }
  return <Layout><Protected><section className={`assistantShell ${historyOpen?'':'historyHidden'}`}>
    <aside className={`assistantSidebar ${historyOpen?'':'sidebarCollapsed'}`}><div className="assistantSideTop"><div className="assistantBrand"><span className="assistantAvatar"><Sparkles size={18}/></span><div><b>Genie</b><small>Your food companion</small></div></div><button className="smallIconButton" onClick={()=>setHistoryOpen(v=>!v)} aria-label="Collapse sidebar"><ArrowLeft size={16}/></button></div><button className="newChatButton" onClick={()=>{setActiveConversation('');setMessages([]);setInteractionId(undefined);setPendingPreview(null);setLargeConfirm('');setTraceOpen({})}}><Plus size={16}/> New conversation</button>{history.length>0&&<><span className="sideCaption">RECENT CONVERSATIONS</span><div className="conversationHistory">{history.map(conversation=><button className={activeConversation===conversation.id?'active':''} key={conversation.id} onClick={()=>openConversation(conversation)}><MessageCircle size={13}/><span>{conversation.title}</span></button>)}</div></>}<span className="sideCaption">QUICK PROMPTS</span><div className="promptList">{promptIdeas.map((idea,i)=><button key={idea} onClick={()=>void send(undefined,idea)}><span>{[<Leaf size={14}/>,<MapPin size={14}/>,<ShieldCheck size={14}/>,<UtensilsCrossed size={14}/>,<Truck size={14}/>][i]}</span>{idea}</button>)}</div><div className="sidebarBottom"><ShieldCheck size={15}/><span>Diet and allergen checks<br/>are built into your order.</span></div></aside>
    <section className="assistantMain"><header className="assistantHeader"><button className="smallIconButton sidebarToggle" onClick={()=>setHistoryOpen(v=>!v)} aria-label="Toggle conversation sidebar"><Menu size={17}/></button><div className="assistantHeaderAvatar"><Sparkles size={16}/></div><div><b>Genie</b><span><i/> {aiStatus?.provider==='gemini'?'Powered by Gemini':'Ready when you are'}</span></div><div className="assistantHeaderControls"><button type="button" className="smallIconButton" onClick={()=>setVoiceOut(v=>!v)} aria-label={voiceOut?'Mute voice replies':'Read replies aloud'} title={voiceOut?'Voice replies ON':'Voice replies OFF'}>{voiceOut?<Volume2 size={15}/>:<VolumeX size={15}/>}</button><button type="button" className="assistantCartButton" onClick={()=>void reviewOrderDirectly()} disabled={loading} title={cart?.items.length?'Preview your order':'Check cart & preview order'}><ShoppingBag size={16}/><span>Review order</span>{cart?.items.length? <b>{cart.items.reduce((n,i)=>n+i.quantity,0)}</b>:null}</button></div></header>
      <div className="conversation">
        {messages.length===0?<div className="welcomePanel"><span className="welcomeOrb"><Sparkles size={26}/></span><span className="eyebrow">{mealContext?.meal_slot?`PERFECT FOR ${mealContext.meal_slot.toUpperCase()} · ${mealContext.time_ist}`:'YOUR AI FOOD COMPANION'}</span><h1>What are you<br/>craving today?</h1><p>{mealContext?.suggestion_hint?`Try ${mealContext.suggestion_hint} — in English, Hinglish, or by voice.`:'Tell me what sounds good. I’ll search real menus and keep your preferences in mind.'}</p><div className="welcomePrompts">{promptIdeas.slice(0,4).map((idea,i)=><button key={idea} onClick={()=>void send(undefined,idea)}><span>{[<Leaf size={15}/>,<MapPin size={15}/>,<ShieldCheck size={15}/>,<UtensilsCrossed size={15}/>][i]}</span>{idea}<ArrowRight size={14}/></button>)}</div><small><ShieldCheck size={13}/> You review and confirm every order.</small></div>:<div className="messageList">{messages.map((m,i)=><article className={`chatMessage ${m.role}`} key={i}><div className="messageAvatar">{m.role==='assistant'?<Sparkles size={15}/>:<UserRound size={15}/>}</div><div className="messageContent"><span className="messageAuthor">{m.role==='assistant'?'Genie':'You'}</span>{m.text?<p>{renderChatText(m.text)}</p>:(loading&&i===messages.length-1?<div className="typingDots"><i/><i/><i/></div>:<p>No response received. Please try again.</p>)}{m.options&&m.options.length>0&&!m.preview&&<div className="chatRecommendations">{m.options.map(option=><div className="chatDishCard" key={option.dish_id}><FoodImage src={cuisinePhoto(option.cuisine,option.name)} alt={option.name}/><div><b>{option.name}</b><span>{option.restaurant}</span><strong><Money value={option.price}/></strong></div><button title={`Add ${option.name} to cart`} onClick={()=>void addRecommendation(option)}><Plus size={15}/></button></div>)}</div>}{m.preview&&<div className="chatOrderCard"><div className="chatOrderTitle"><span><ShoppingBag size={15}/></span><div><b>Order preview</b><small>{(m.preview.restaurant?.name||m.preview.summary.restaurant?.name||m.preview.summary.items[0]?.restaurant_name)?`From ${m.preview.restaurant?.name||m.preview.summary.restaurant?.name||m.preview.summary.items[0]?.restaurant_name}${(m.preview.restaurant?.city||m.preview.summary.restaurant?.city)?` · ${m.preview.restaurant?.city||m.preview.summary.restaurant?.city}`:''}${m.preview.estimated_delivery_minutes?` · ~${m.preview.estimated_delivery_minutes} min`:''}`:'Review every item before confirming'}</small></div><BadgeCheck size={17}/></div><div className="chatPreviewItems">{m.preview.summary.items.map(item=><div key={item.dish_id}><span>{item.quantity} × {item.name}</span><b><Money value={item.line_total}/></b></div>)}</div><div className="chatPreviewTotal"><span>Total including delivery</span><b><Money value={m.preview.summary.total}/></b></div>{m.preview.summary.total>2000&&<p className="highValueNotice">Orders over ₹2,000 need one additional confirmation.</p>}<button className="button primary fullButton" onClick={()=>void confirmPreview(m.preview!)} disabled={loading}>{m.preview.summary.total>2000&&largeConfirm!==m.preview.confirmation_id?'Confirm once more':'Confirm and place order'} <ArrowRight size={14}/></button><small>Confirmation expires in {Math.ceil(m.preview.expires_in_seconds/60)} minutes.</small></div>}{m.order&&<div className="chatOrderCard orderPlacedCard"><span className="eyebrow">ORDER CONFIRMED</span><b>{m.order.order_id}</b><span><Money value={m.order.total}/> · {m.order.status}</span><Link to={`/orders/${m.order.order_id}`}>Track your order <ArrowRight size={14}/></Link></div>}{m.trace&&m.trace.length>0&&<div className="toolTrace"><button className="traceToggle" onClick={()=>setTraceOpen(v=>({...v,[i]:!v[i]}))}><span className="tracePulse"><Check size={12}/></span>{m.trace.length} MCP {m.trace.length===1?'tool':'tools'} executed <ChevronDown size={14} className={traceOpen[i]?'rotated':''}/></button>{traceOpen[i]&&<div className="traceDetails">{m.trace.map((t,j)=><div key={j}><span className="traceCheck"><Check size={11}/></span><code>{t.tool}</code><small>{t.status||'completed'}{t.result_count!==undefined?` · ${t.result_count} results`:''}</small></div>)}</div>}</div>}</div></article>)}{loading&&messages[messages.length-1]?.role!=='assistant'&&<article className="chatMessage assistant"><div className="messageAvatar"><Sparkles size={15}/></div><div className="messageContent"><span className="messageAuthor">Genie is thinking</span><div className="typingDots"><i/><i/><i/></div></div></article>}<div ref={setEndNode}/></div>}
      </div><form className="composer" onSubmit={e=>void send(e)}><textarea aria-label="Message Genie" rows={1} value={text} onChange={e=>setText(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();void send()}}} placeholder={listening?'Listening… speak your order':'Tell Genie what you’re craving (English, Hinglish, or mic)…'}/><div className="composerFooter"><span><Sparkles size={13}/> Genie checks your preferences & streams tool calls live</span><div className="composerActions">{speechSupported&&<button type="button" className={`voiceButton ${listening?'listening':''}`} onClick={startVoiceInput} disabled={loading} aria-label="Speak order" title="Voice order (English / Hinglish)">{listening?<MicOff size={16}/>:<Mic size={16}/>}</button>}<button type="submit" disabled={loading||!text.trim()} aria-label="Send message"><Send size={17}/></button></div></div></form><div className="assistantDisclaimer">Genie can make mistakes. Check your order and confirm before checkout.</div>
    </section>
    <aside className="assistantCartPanel"><div className="cartPanelHead"><div><span className="eyebrow">{cart?.restaurant?.name?`FROM ${cart.restaurant.name.toUpperCase()}`:'READY FOR A LOOK?'}</span><h3>Your cart</h3></div><Link to="/cart" aria-label="Open full cart"><ArrowUpRight size={17}/></Link></div>{cart?.items.length? <><div className="miniCartItems">{cart.items.map(item=><div className="miniCartItem" key={item.id}><span>{item.quantity}×</span><div><b>{item.name}</b><small><Money value={item.price}/> each</small></div><strong><Money value={item.line_total}/></strong></div>)}</div><div className="miniCartTotal"><span>Total</span><b><Money value={cart.total}/></b></div><button className="button primary fullButton" onClick={()=>void reviewOrderDirectly()} disabled={loading}>Review your order <ArrowRight size={15}/></button></>:<div className="miniCartEmpty"><span><ShoppingBag size={20}/></span><b>Nothing in here yet</b><p>Ask Genie to find something delicious.</p></div>}<div className="cartSafety"><ShieldCheck size={15}/><span>Your order is only placed after you review and confirm.</span></div></aside>
  </section></Protected></Layout>
}
function CheckoutPage(){
  const [cart,setCart]=useState<Cart|null>(null);const [addresses,setAddresses]=useState<Array<{id:string;line1:string;city:string;label:string;is_default:boolean}>>([]);const [address,setAddress]=useState('');const [line1,setLine1]=useState('');const [city,setCity]=useState('Bengaluru');const [preview,setPreview]=useState<{confirmation_id:string;expires_in_seconds:number}|null>(null);const [largeConfirm,setLargeConfirm]=useState('');const [order,setOrder]=useState<Order|null>(null);const [error,setError]=useState('');const [loading,setLoading]=useState(false)
  async function load(){try{const [c,a]=await Promise.all([api<Cart>('/api/cart'),api<typeof addresses>('/api/profile/addresses')]);setCart(c);setAddresses(a);setAddress(a.find(x=>x.is_default)?.id||a[0]?.id||'')}catch(e){setError((e as Error).message)}}
  useEffect(()=>{void load()},[])
  async function addAddress(e:FormEvent){e.preventDefault();try{const a=await api<{id:string}>('/api/profile/addresses',{method:'POST',body:JSON.stringify({label:'Home',line1,city,is_default:addresses.length===0})});setAddresses(prev=>[...prev,{id:a.id,label:'Home',line1,city,is_default:prev.length===0}]);setAddress(a.id);setLine1('');setError('')}catch(e){setError((e as Error).message)}}
  async function previewOrder(){setLoading(true);try{setPreview(await api('/api/orders/preview',{method:'POST'}));setLargeConfirm('');setError('')}catch(e){setError((e as Error).message)}finally{setLoading(false)}}
  async function place(){if(!preview)return;if((cart?.total||0)>2000&&largeConfirm!==preview.confirmation_id){setLargeConfirm(preview.confirmation_id);setError('Orders over ₹2,000 require one extra confirmation. Click Confirm once more to place it.');return}setLoading(true);try{const qs=new URLSearchParams({confirmation_id:preview.confirmation_id});if(address)qs.set('address_id',address);setOrder(await api<Order>(`/api/orders?${qs}`,{method:'POST'}));setError('')}catch(e){setError((e as Error).message)}finally{setLoading(false)}}
  return <Layout><Protected>{order?<section className="confirmationPage"><span className="confirmationCheck"><Check size={28}/></span><span className="eyebrow">THAT’S A WRAP</span><h1>Your order is confirmed.</h1><p>Order <b>{order.id}</b> is with {order.restaurant.name}. Estimated delivery: {order.estimated_delivery_minutes} minutes.</p><div className="confirmationActions"><Link className="button primary" to={`/orders/${order.id}`}>Track your order <ArrowRight size={16}/></Link><Link className="button outline" to="/restaurants">Keep exploring</Link></div></section>:<><section className="pageTitle"><span className="eyebrow">ONE LAST LOOK</span><h1>Review your order.</h1><p>Delivery, your way. Your order only goes through when you confirm.</p></section><section className="checkoutLayout"><div className="checkoutMain"><section className="checkoutCard"><div className="checkoutCardHeading"><span>01</span><div><h2>Where should it go?</h2><p>Choose a saved address or add a new one.</p></div></div>{addresses.map(a=><label className={`addressCard ${address===a.id?'selected':''}`} key={a.id}><input type="radio" name="address" checked={address===a.id} onChange={()=>setAddress(a.id)}/><span className="addressPin"><MapPin size={16}/></span><span><b>{a.label||'Delivery address'}</b><small>{a.line1}, {a.city}</small></span>{address===a.id&&<Check size={17}/>}</label>)}<form className="addAddressForm" onSubmit={e=>void addAddress(e)}><input value={line1} onChange={e=>setLine1(e.target.value)} placeholder="Add a delivery address" required/><select value={city} onChange={e=>setCity(e.target.value)}>{cities.map(c=><option key={c}>{c}</option>)}</select><Button type="submit" variant="outline"><Plus size={15}/> Add address</Button></form></section><section className="checkoutCard"><div className="checkoutCardHeading"><span>02</span><div><h2>Review the details</h2><p>Check your items before confirming.</p></div></div>{cart?.items.map(i=><div className="checkoutItem" key={i.id}><span className="checkoutQty">{i.quantity}</span><span>{i.name}</span><b><Money value={i.line_total}/></b></div>)}{error&&<div className="formError" role="alert">{error}</div>}{preview?<div className="previewNotice"><BadgeCheck size={17}/><span>Order validated. Confirmation is ready for 10 minutes.</span><small>#{preview.confirmation_id.slice(0,8)}</small></div>:<Button variant="outline" onClick={()=>void previewOrder()} disabled={!cart?.items.length||loading}>{loading?'Checking your order…':'Validate and preview order'} <ArrowRight size={15}/></Button>}</section></div><aside className="orderSummary"><span className="eyebrow">ORDER TOTAL</span><h2>Price summary</h2><div><span>Subtotal</span><b><Money value={cart?.subtotal||0}/></b></div><div><span>Delivery</span><b><Money value={cart?.delivery_fee||0}/></b></div><div className="summaryTotal"><span>Total due</span><b><Money value={cart?.total||0}/></b></div><div className="safeCheckout"><ShieldCheck size={16}/><span>Dietary restrictions and allergens are verified at checkout.</span></div><Button className="fullButton" onClick={()=>void place()} disabled={!preview||loading}>{loading?'Placing order…':((cart?.total||0)>2000&&preview&&largeConfirm!==preview.confirmation_id?'Review & confirm again':'Confirm and place order')} <ArrowRight size={16}/></Button><small className="noChargeNote">Nothing is placed until you confirm here.</small></aside></section></>}</Protected></Layout>
}
function OrdersPage(){
  const [orders,setOrders]=useState<Order[]>([]);const [error,setError]=useState('')
  useEffect(()=>{api<Order[]>('/api/orders').then(setOrders).catch(e=>setError((e as Error).message))},[])
  return <Layout><Protected><section className="pageTitle"><span className="eyebrow">YOUR GOOD FOOD HISTORY</span><h1>Orders, past and present.</h1><p>A little look back at the good stuff.</p></section><section className="ordersPage">{error&&<div className="formError">{error}</div>}{orders.length?orders.map(o=><Link className="historyCard" key={o.id} to={`/orders/${o.id}`}><FoodImage src={cuisinePhoto()} alt={o.restaurant.name}/><div className="historyDetails"><span className="statusText">{o.status.replaceAll('_',' ')}</span><h3>{o.restaurant.name}</h3><p>{o.items.map(i=>`${i.quantity} × ${i.name}`).join(' · ')}</p><small>{new Date(o.created_at).toLocaleDateString()}</small></div><div className="historyTotal"><b><Money value={o.total}/></b><span>Order {o.id}</span><ArrowRight size={16}/></div></Link>):<EmptyState title="No orders yet" body="When you find something delicious, your order history will be right here." action={<Link to="/restaurants" className="button primary">Explore restaurants <ArrowRight size={15}/></Link>}/>}</section></Protected></Layout>
}
function OrderDetail(){
  const {id}=useParams();const [order,setOrder]=useState<Order|null>(null);const [error,setError]=useState('')
  async function load(){try{setOrder(await api<Order>(`/api/orders/${id}`))}catch(e){setError((e as Error).message)}}
  useEffect(()=>{
    void load()
    let active=true
    const auth=token()
    if(auth){
      fetch(`${API_BASE_URL}/api/orders/${id}/stream`,{headers:{Authorization:`Bearer ${auth}`,Accept:'text/event-stream'}})
        .then(async response=>{if(!response.ok||!response.body)return;const reader=response.body.getReader();const decoder=new TextDecoder();while(active){const {done,value}=await reader.read();if(done)break;const content=decoder.decode(value,{stream:true});if(content.includes('data:'))await load()}})
        .catch(()=>{})
    }
    const timer=window.setInterval(()=>void load(),15000)
    return()=>{active=false;window.clearInterval(timer)}
  },[id])
  async function cancel(){try{setOrder(await api<Order>(`/api/orders/${id}/cancel`,{method:'POST'}));setError('')}catch(e){setError((e as Error).message)}}
  async function advance(){try{setOrder(await api<Order>(`/api/orders/${id}/advance`,{method:'POST'}));setError('')}catch(e){setError((e as Error).message)}}
  const steps=['PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED'];const active=steps.indexOf(order?.status==='CONFIRMED'?'ACCEPTED':(order?.status||'PLACED'))
  return <Layout><Protected><section className="pageTitle"><span className="eyebrow">GOOD THINGS ARE ON THE WAY</span><h1>Order tracking</h1><p>Your order, updated as it moves along.</p></section>{error&&<div className="formError orderError">{error}</div>}{order&&<section className="trackingLayout"><div className="trackingMain"><div className="trackingHero"><span className="statusPill"><i/> {order.status.replaceAll('_',' ')}</span><h2>{order.restaurant.name}</h2><span className="orderId">ORDER {order.id}</span><div className="etaCard"><span><Truck size={19}/></span><div><small>ESTIMATED DELIVERY</small><b>{order.status==='DELIVERED'?'Delivered':order.status==='CANCELLED'?'Order cancelled':`${order.estimated_delivery_minutes} minutes`}</b></div><Clock3 size={19}/></div></div><div className="trackingSteps">{steps.map((step,i)=><div className={`trackingStep ${i<=active?'complete':''} ${i===active?'current':''}`} key={step}><span>{i<active?<Check size={13}/>:i+1}</span><div><b>{step.replaceAll('_',' ')}</b>{order.events.find(event=>event.status===step)&&<small>{new Date(order.events.find(event=>event.status===step)!.created_at).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})}</small>}</div></div>)}</div><div className="confirmationActions">{['PLACED','ACCEPTED','CONFIRMED','PREPARING'].includes(order.status)&&<Button variant="outline" onClick={()=>void cancel()}>Cancel order</Button>}{!['DELIVERED','CANCELLED'].includes(order.status)&&<Button variant="outline" onClick={()=>void advance()}>Simulate next step</Button>}</div></div><aside className="orderSummary"><span className="eyebrow">IN THIS ORDER</span><h2>Your picks</h2>{order.items.map(i=><div className="trackingItem" key={i.dish_id}><span>{i.quantity}× {i.name}</span><b><Money value={i.quantity*i.unit_price}/></b></div>)}<div className="summaryTotal"><span>Total</span><b><Money value={order.total}/></b></div><Link className="button outline fullButton" to="/orders"><ArrowLeft size={15}/> Back to orders</Link></aside></section>}</Protected></Layout>
}
function PreferencesForm({profile,setProfile}:{profile:any;setProfile:(p:any)=>void}){
  const allergens=['peanut','tree_nut','dairy','gluten','soy','egg','shellfish']
  return <>
    <div className="profileFieldGrid">
      <label>Your city<select value={profile.city||'Bengaluru'} onChange={e=>setProfile({...profile,city:e.target.value})}>{cities.map(c=><option key={c}>{c}</option>)}</select></label>
      <label>Dietary preference<select value={profile.diet||'veg'} onChange={e=>setProfile({...profile,diet:e.target.value})}><option value="veg">Vegetarian</option><option value="jain">Jain</option><option value="eggetarian">Eggetarian</option><option value="nonveg">Non-vegetarian</option></select></label>
    </div>
    <div className="budgetField">
      <div className="budgetHeader"><span>Usual budget</span><span className="rangeValue"><Money value={profile.budget||500}/></span></div>
      <input type="range" min="100" max="2000" step="50" value={profile.budget||500} onChange={e=>setProfile({...profile,budget:Number(e.target.value)})}/>
      <div className="rangeScale"><span>₹100</span><span>₹1,000</span><span>₹2,000</span></div>
    </div>
    <fieldset className="allergenFieldset">
      <legend>Allergens to avoid</legend>
      <div className="allergenGrid">
        {allergens.map(a=>{
          const checked=(profile.allergens||[]).includes(a)
          return <label className={`allergenChip ${checked?'active':''}`} key={a}>
            <input type="checkbox" checked={checked} onChange={e=>setProfile({...profile,allergens:e.target.checked?[...(profile.allergens||[]),a]:profile.allergens.filter((v:string)=>v!==a)})}/>
            {checked&&<Check size={12}/>}
            <span>{a.replace('_',' ')}</span>
          </label>
        })}
      </div>
    </fieldset>
  </>
}
function ProfilePage(){
  const [profile,setProfile]=useState<any>(null);const [addresses,setAddresses]=useState<Array<{id:string;line1:string;city:string;label:string;is_default:boolean}>>([]);const [line1,setLine1]=useState('');const [addressCity,setAddressCity]=useState('Bengaluru');const [message,setMessage]=useState('');const [error,setError]=useState('')
  useEffect(()=>{api('/api/auth/me').then(setProfile).catch(e=>setError((e as Error).message));api<typeof addresses>('/api/profile/addresses').then(setAddresses).catch(e=>setError((e as Error).message))},[])
  async function save(e:FormEvent){e.preventDefault();try{setProfile(await api('/api/profile',{method:'PATCH',body:JSON.stringify(profile)}));setMessage('Your preferences are saved.');setError('')}catch(e){setError((e as Error).message)}}
  async function addAddress(e:FormEvent){e.preventDefault();try{const result=await api<typeof addresses[number]>('/api/profile/addresses',{method:'POST',body:JSON.stringify({label:'Home',line1,city:addressCity,is_default:addresses.length===0})});setAddresses(prev=>[...prev,result]);setLine1('');setMessage('Address added.');setError('')}catch(e){setError((e as Error).message)}}
  return <Layout><Protected><section className="pageTitle profilePageTitle"><span className="eyebrow">A LITTLE MORE PERSONAL</span><h1>Your table, your way.</h1><p>Tell Genie what matters so every recommendation feels more like you.</p></section>{error&&<div className="formError orderError">{error}</div>}{profile&&<section className="profileLayout"><nav className="profileNav"><a className="selected"><UserRound size={16}/> Food preferences</a><a href="#addresses"><MapPin size={16}/> Delivery addresses</a><Link to="/orders"><ShoppingBag size={16}/> Order history</Link><Link to="/about"><Settings size={16}/> About Twiggy</Link></nav><form className="profileCard profileCardEnhanced" onSubmit={e=>void save(e)}><div className="profileCardHeader"><span className="eyebrow">YOUR GENIE PROFILE</span><h2>Preferences that travel with you.</h2><p>Your settings help Genie find safe, tailored options. The backend always rechecks dishes when you add them to your cart.</p></div><div className="profileFieldGrid"><label>Full name<input value={profile.name||''} onChange={e=>setProfile({...profile,name:e.target.value})} required/></label><label>Email address<input value={profile.email||''} disabled/></label></div><PreferencesForm profile={profile} setProfile={setProfile}/><div className="profileCardFooter"><Button type="submit">Save my preferences <Check size={15}/></Button>{message&&<div className="formSuccess" role="status"><Check size={15}/>{message}</div>}</div></form><section className="addressBook addressBookEnhanced" id="addresses"><span className="eyebrow">DELIVERY ADDRESSES</span><h2>Good food, right to you.</h2>{addresses.length>0?addresses.map(a=><div className="savedAddress" key={a.id}><span><MapPin size={16}/></span><div><b>{a.label||'Delivery address'}</b><small>{a.line1}, {a.city}</small></div>{a.is_default&&<em>Default</em>}</div>):<p className="emptyAddressNote">No saved addresses yet. Add one below for distance-based delivery ETA.</p>}<form className="addAddressForm vertical" onSubmit={e=>void addAddress(e)}><input value={line1} onChange={e=>setLine1(e.target.value)} required placeholder="Street address"/><select value={addressCity} onChange={e=>setAddressCity(e.target.value)}>{cities.map(c=><option key={c}>{c}</option>)}</select><Button type="submit" variant="outline"><Plus size={15}/> Save address</Button></form></section></section>}</Protected></Layout>
}
function SettingsPage(){
  const [profile,setProfile]=useState<{name:string;email:string;city:string;diet:string}|null>(null)
  const navigate=useNavigate()
  useEffect(()=>{api<{name:string;email:string;city:string;diet:string}>('/api/auth/me').then(setProfile).catch(()=>setProfile(null))},[])
  function logout(){localStorage.removeItem('twiggy_token');navigate('/')}
  return <Layout><Protected><section className="pageTitle"><span className="eyebrow">YOUR ACCOUNT, YOUR CALL</span><h1>Account settings.</h1><p>Manage your profile, ordering preferences and session.</p></section><section className="settingsPage"><div className="settingsCard"><span className="settingsIcon"><UserRound size={18}/></span><div><span className="eyebrow">ACCOUNT DETAILS</span><h2>{profile?.name||'Your account'}</h2><p>{profile?.email||'Loading account details…'}</p><small>{profile?.city||''}</small></div><Link className="button outline" to="/profile">Edit preferences <ArrowRight size={14}/></Link></div><div className="settingsCard"><span className="settingsIcon"><ShieldCheck size={18}/></span><div><span className="eyebrow">FOOD SAFETY</span><h2>Your profile is the source of truth.</h2><p>{profile?`${profile.diet} preferences and saved allergens are checked when dishes are added and orders are placed.`:'Sign in to review your food preferences.'}</p></div><Link className="button outline" to="/profile">Review dietary settings <ArrowRight size={14}/></Link></div><div className="settingsCard signoutCard"><span className="settingsIcon"><LogOut size={18}/></span><div><span className="eyebrow">SESSION</span><h2>Ready to sign out?</h2><p>You can sign in again any time to pick up where you left off.</p></div><Button variant="outline" onClick={logout}>Sign out <LogOut size={14}/></Button></div></section></Protected></Layout>
}
function OnboardingPage(){
  const [profile,setProfile]=useState<any>({diet:'veg',allergens:[],city:'Bengaluru',budget:500});const [saving,setSaving]=useState(false);const [error,setError]=useState('');const navigate=useNavigate()
  async function save(e:FormEvent){e.preventDefault();setSaving(true);try{await api('/api/profile',{method:'PATCH',body:JSON.stringify(profile)});navigate('/profile')}catch(e){setError((e as Error).message)}finally{setSaving(false)}}
  return <Layout><Protected><section className="onboardingWrap"><div className="onboardingIntro"><span className="welcomeOrb"><Sparkles size={24}/></span><span className="eyebrow">A GOOD PLACE TO START</span><h1>Help Genie get<br/>to know you.</h1><p>Set your preferences now. You can change them any time.</p><span><ShieldCheck size={15}/> Your preferences are private and always editable.</span></div><form className="profileCard onboardingCard" onSubmit={e=>void save(e)}><span className="eyebrow">YOUR FOOD PROFILE</span><PreferencesForm profile={profile} setProfile={setProfile}/>{error&&<div className="formError">{error}</div>}<Button type="submit" disabled={saving}>{saving?'Saving…':'Save and continue'} <ArrowRight size={15}/></Button><Link className="skipLink" to="/">I’ll do this later</Link></form></section></Protected></Layout>
}
function AboutPage(){
  return <Layout><section className="aboutHero"><span className="eyebrow">FOOD, WITH A LITTLE MORE THOUGHT</span><h1>Your AI-powered<br/>food ordering companion.</h1><p>Twiggy Genie brings real local menus and conversational AI together — so finding what you want feels simple, personal and safe.</p><Link className="button primary" to="/chat">Talk to Genie <ArrowRight size={16}/></Link></section><section className="aboutValues"><article><span><Sparkles/></span><h3>Natural by nature</h3><p>Say what you're craving, not what you think a search box wants to hear.</p></article><article><span><ShieldCheck/></span><h3>Preferences matter</h3><p>Diet and allergens are checked against dish data, not left to chance.</p></article><article><span><Bot/></span><h3>Open to assistants</h3><p>MCP lets compatible AI clients work with the same commerce tools, with your permission.</p></article></section><section className="aboutMcp"><div><span className="eyebrow">THE OPEN AI WEB</span><h2>Good food shouldn't live in a walled garden.</h2><p>Twiggy Genie exposes restaurant search, menus, cart, checkout and tracking through an authenticated Model Context Protocol server. The same order rules are checked server-side whichever client you use.</p><a href={`${API_BASE_URL}/docs`} target="_blank" rel="noreferrer" className="textLink">MCP endpoint & API docs <ArrowUpRight size={15}/></a></div><span className="mcpDiagram"><Bot/><ArrowRight/><Store/><ArrowRight/><ShoppingBag/></span></section><section className="aboutCta"><h2>Curious what Genie finds for you?</h2><Link className="button primary" to="/restaurants">Explore real menus <ArrowRight size={16}/></Link></section></Layout>
}
function NotFound(){return <Layout><section className="notFound"><span className="eyebrow">WE LOST THE MENU</span><h1>That page isn't here.</h1><p>Try exploring restaurants or ask Genie for a hand.</p><Link className="button primary" to="/">Back to Twiggy Genie <ArrowRight size={15}/></Link></section></Layout>}
export default function App(){
  const location=useLocation()
  useEffect(()=>{window.scrollTo({top:0,behavior:'instant'})},[location.pathname])
  return <Routes><Route path="/" element={<Home/>}/><Route path="/login" element={<AuthPage mode="login"/>}/><Route path="/signup" element={<AuthPage mode="signup"/>}/><Route path="/onboarding" element={<OnboardingPage/>}/><Route path="/restaurants" element={<RestaurantList/>}/><Route path="/restaurants/:id" element={<RestaurantDetail/>}/><Route path="/chat" element={<ChatPage/>}/><Route path="/cart" element={<CartPage/>}/><Route path="/checkout" element={<CheckoutPage/>}/><Route path="/orders" element={<OrdersPage/>}/><Route path="/orders/:id" element={<OrderDetail/>}/><Route path="/profile" element={<ProfilePage/>}/><Route path="/settings" element={<SettingsPage/>}/><Route path="/about" element={<AboutPage/>}/><Route path="*" element={<NotFound/>}/></Routes>
}
