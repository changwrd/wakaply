export const ids={procedure:'02db1300-8bef-4802-97db-4b612e74180f',request:'02db1300-8bef-4802-97db-4b612e741810',result:'02db1300-8bef-4802-97db-4b612e741811'};
const ubl='urn:oasis:names:specification:ubl:schema:xsd:',ef='http://data.europa.eu/p27/';
const lot=(id,details='')=>`<cac:ProcurementProjectLot><cbc:ID schemeName="Lot">${id}</cbc:ID><cac:ProcurementProject>${details}</cac:ProcurementProject>
<cac:TenderingProcess><cac:TenderSubmissionDeadlinePeriod><cbc:EndDate>2026-12-26+01:00</cbc:EndDate></cac:TenderSubmissionDeadlinePeriod></cac:TenderingProcess></cac:ProcurementProjectLot>`;
const fields=`<cac:RequestedTenderTotal><cbc:EstimatedOverallContractAmount currencyID="EUR">10000.005</cbc:EstimatedOverallContractAmount></cac:RequestedTenderTotal>
<cac:MainCommodityClassification><cbc:ItemClassificationCode listName="cpv">42513000</cbc:ItemClassificationCode></cac:MainCommodityClassification>
<cac:RealizedLocation><cac:Address><cbc:StreetName>123 Fictional Private Street</cbc:StreetName><cbc:CountrySubentityCode listName="nuts">FR101</cbc:CountrySubentityCode>
<cac:Country><cbc:IdentificationCode listName="country">FRA</cbc:IdentificationCode></cac:Country></cac:Address></cac:RealizedLocation>`;
const result=(id,lot,status,reason)=>`<efac:LotResult><cbc:ID schemeName="result">${id}</cbc:ID>
<cbc:TenderResultCode listName="winner-selection-status">${status}</cbc:TenderResultCode>${reason?`<efac:DecisionReason><efbc:DecisionReasonCode listName="non-award-justification">${reason}</efbc:DecisionReasonCode></efac:DecisionReason>`:''}
<efac:TenderLot><cbc:ID schemeName="Lot">${lot}</cbc:ID></efac:TenderLot></efac:LotResult>`;
export function tedXml({day='2026-12-18',publication='123456-2026',kind='competition',version='01',replaces,reason='cancel',second=true}={}){
 const award=kind==='result',root=award?'ContractAwardNotice':'ContractNotice';
 return `<?xml version="1.0" encoding="UTF-8"?>
<${root} xmlns="${ubl}${root}-2" xmlns:cbc="${ubl}CommonBasicComponents-2" xmlns:cac="${ubl}CommonAggregateComponents-2" xmlns:ext="${ubl}CommonExtensionComponents-2"
 xmlns:efext="${ef}eforms-ubl-extensions/1" xmlns:efbc="${ef}eforms-ubl-extension-basic-components/1" xmlns:efac="${ef}eforms-ubl-extension-aggregate-components/1">
 <ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent><efext:EformsExtension>
 ${award?`<efac:NoticeResult>${result('RES-0001','LOT-0001','clos-nw','no-rece')}${second?result('RES-0002','LOT-0002','selec-w'):''}</efac:NoticeResult>`:''}
 ${replaces?`<efac:Changes><efbc:ChangedNoticeIdentifier>${replaces}</efbc:ChangedNoticeIdentifier><efac:ChangeReason><cbc:ReasonCode listName="change-corrig-justification">${reason}</cbc:ReasonCode></efac:ChangeReason></efac:Changes>`:''}
 <efac:Publication><efbc:NoticePublicationID schemeName="ojs-notice-id">${publication}</efbc:NoticePublicationID><efbc:PublicationDate>${day}+01:00</efbc:PublicationDate></efac:Publication>
 </efext:EformsExtension></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>
 <cbc:ID schemeName="notice-id">${award?ids.result:ids.request}</cbc:ID><cbc:ContractFolderID>${ids.procedure}</cbc:ContractFolderID><cbc:VersionID>${version}</cbc:VersionID>
 <cbc:NoticeTypeCode listName="${kind}">${award?'can-standard':'cn-standard'}</cbc:NoticeTypeCode><cbc:NoticeLanguageCode>ENG</cbc:NoticeLanguageCode>
 <cac:ContractingParty><cac:Party><cac:PostalAddress><cac:Country><cbc:IdentificationCode listName="country">BEL</cbc:IdentificationCode></cac:Country></cac:PostalAddress>
 <cac:Contact><cbc:ElectronicMail>fake-private@fixture.invalid</cbc:ElectronicMail><cbc:Telephone>+32 123 456</cbc:Telephone></cac:Contact></cac:Party></cac:ContractingParty>
 ${lot('LOT-0001',fields)}${second?lot('LOT-0002',award?'':`<cac:RequestedTenderTotal><cbc:EstimatedOverallContractAmount currencyID="JPY">111111</cbc:EstimatedOverallContractAmount></cac:RequestedTenderTotal>`):''}
 </${root}>`;
}
export function tedMock(day='2026-12-18'){
 return async (url,init)=>{
  if(url==='https://api.ted.europa.eu/v3/notices/search'){
   const {query,page}=JSON.parse(init.body);
   const result=query.includes('form-type=result');
   const notices=[{'publication-number':result?['123457-2026','0123457-2026']:'123456-2026',
    'publication-date':`${day}+01:00`,'form-type':result?'result':'competition',
    'classification-cpv':['42513000',result?'42513000':'45000000'],
    'place-of-performance-country-lot':result?['FRA','FRA']:['DEU','FRA'],
    ...(result?{'non-award-justification':['no-rece','no-rece']}:{}),
    contact:'not-for-import@fixture.invalid'}];
   return Response.json({timedOut:false,totalNoticeCount:1,notices:page===1?notices:[]});
  }
  throw Error('Unexpected fixture endpoint');
 };
}
