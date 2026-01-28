
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';

/**
 * Generates a PDF from an HTML element and returns it as a Blob.
 * Optimized for high-resolution capture and accurate aspect ratio scaling on A4.
 */
export const generatePDFBlob = async (element: HTMLElement, fileName: string): Promise<Blob> => {
  if (!element) {
    throw new Error("Element for PDF generation not found.");
  }

  // Ensure layouts are settled
  await new Promise(resolve => setTimeout(resolve, 800));

  try {
    const canvas = await html2canvas(element, {
      scale: 3, // Increased scale for print-ready quality
      useCORS: true,
      logging: false,
      backgroundColor: '#ffffff',
      windowWidth: 1200, // Fixed width for predictable layout
      onclone: (clonedDoc) => {
        const id = element.id;
        if (id) {
          const clonedElement = clonedDoc.getElementById(id);
          if (clonedElement) {
            clonedElement.style.visibility = 'visible';
            clonedElement.style.opacity = '1';
            clonedElement.style.display = 'flex'; // Templates use flex
            clonedElement.style.position = 'relative';
            clonedElement.style.left = '0';
            clonedElement.style.top = '0';
          }
        }
      }
    });

    const imgData = canvas.toDataURL('image/jpeg', 1.0);
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4'
    });

    const pdfWidth = pdf.internal.pageSize.getWidth();
    const pdfHeight = pdf.internal.pageSize.getHeight();
    const canvasWidth = canvas.width;
    const canvasHeight = canvas.height;
    
    // Calculate proportions to fit A4 page
    const contentRatio = canvasWidth / canvasHeight;
    const pageRatio = pdfWidth / pdfHeight;

    let finalWidth, finalHeight;

    if (contentRatio > pageRatio) {
      // Content is wider than page
      finalWidth = pdfWidth;
      finalHeight = pdfWidth / contentRatio;
    } else {
      // Content is taller than page
      finalHeight = pdfHeight;
      finalWidth = pdfHeight * contentRatio;
    }

    // Centering image on the page
    const offsetX = (pdfWidth - finalWidth) / 2;
    const offsetY = (pdfHeight - finalHeight) / 2;

    pdf.addImage(imgData, 'JPEG', offsetX, offsetY, finalWidth, finalHeight);
    return pdf.output('blob');
  } catch (error) {
    console.error(`[pdfService] Failed to generate PDF for ${fileName}:`, error);
    throw error;
  }
};
