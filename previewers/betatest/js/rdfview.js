$(document).ready(function() {
    startPreview(true);
});
    
function translateBaseHtmlPage() {
    // TODO fix translation for RDF preview text
    // var x3dPreviewText = $.i18n( "x3dPreviewText" );
    // $( '.x3dPreviewText' ).text( x3dPreviewText );
}

function writeContentAndData(data, fileUrl, file, title, authors) {
    addStandardPreviewHeader(file, title, authors);
    
    /** Human readable formats could also be displayed (as text or xml or json).*/
    options = {};  // Custom rules
    $('.preview').append($("<pre/>").html(filterXSS(data,options)));
    
    // TODO some real RDF stuff here
}
