import {defineConfig} from '@playwright/test';
const isolated=process.env.PLAYWRIGHT_INSIGHTS_ORIGIN??process.env.PLAYWRIGHT_PUBLIC_EVIDENCE_ORIGIN??process.env.PLAYWRIGHT_AUTH_ORIGIN;
if(isolated&&!/^http:\/\/localhost:\d{1,5}$/.test(isolated))throw new Error('Insights preview requires an isolated loopback server.');
export default defineConfig({
 testDir:'./tests/browser',timeout:90000,expect:{timeout:15000},reporter:'list',
 use:{baseURL:isolated??'http://localhost:3001',trace:'retain-on-failure',browserName:'chromium',launchOptions:{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}},
 webServer:isolated?undefined:{command:'npm run dev',url:'http://localhost:3001/en',reuseExistingServer:!process.env.CI,timeout:120000}
});
