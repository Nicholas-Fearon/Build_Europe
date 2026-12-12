import type {NextConfig} from 'next';
const privateHeaders=[{key:'Cache-Control',value:'private, no-store, max-age=0'},{key:'X-Robots-Tag',value:'noindex, nofollow'}];
const config:NextConfig={
  turbopack:{root:process.cwd()},devIndicators:false,poweredByHeader:false,
  async headers(){return [
    {source:'/:path*',headers:[
      {key:'Strict-Transport-Security',value:'max-age=63072000; includeSubDomains'},
      {key:'X-Content-Type-Options',value:'nosniff'},
      {key:'X-Frame-Options',value:'DENY'},
      {key:'Referrer-Policy',value:'strict-origin-when-cross-origin'},
      {key:'Cross-Origin-Opener-Policy',value:'same-origin'},
      {key:'Permissions-Policy',value:'camera=(), microphone=(), geolocation=(), payment=(), usb=()'},
    ]},
    {source:'/admin/:path*',headers:privateHeaders},
    {source:'/api/:path*',headers:privateHeaders},
    {source:'/tickets/success',headers:privateHeaders},
    // Ticket pages carry a bearer token in the URL: never cache, index, or leak it via Referer.
    {source:'/t/:path*',headers:[...privateHeaders,{key:'Referrer-Policy',value:'no-referrer'}]},
    // Later entries override earlier ones: only the door scanner may use the camera.
    {source:'/admin/check-in',headers:[{key:'Permissions-Policy',value:'camera=(self), microphone=(), geolocation=(), payment=(), usb=()'}]},
  ];},
};
export default config;
