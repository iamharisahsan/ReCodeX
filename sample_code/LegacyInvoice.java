import java.util.Vector;

public class LegacyInvoice {
    private Vector items;
    private double taxRate;

    public LegacyInvoice(double taxRate) {
        this.items = new Vector();
        this.taxRate = taxRate;
    }

    public void addItem(String name, double price, int qty) {
        Vector item = new Vector();
        item.addElement(name);
        item.addElement(new Double(price));
        item.addElement(new Integer(qty));
        items.addElement(item);
    }

    public double calculateTotal() {
        double subtotal = 0;
        for (int i = 0; i < items.size(); i++) {
            Vector item = (Vector) items.elementAt(i);
            double price = ((Double) item.elementAt(1)).doubleValue();
            int qty = ((Integer) item.elementAt(2)).intValue();
            subtotal = subtotal + (price * qty);
        }
        double tax = subtotal * taxRate;
        return subtotal + tax;
    }

    public void printInvoice() {
        System.out.println("---- INVOICE ----");
        for (int i = 0; i < items.size(); i++) {
            Vector item = (Vector) items.elementAt(i);
            System.out.println(item.elementAt(0) + " x" + item.elementAt(2) + " @ " + item.elementAt(1));
        }
        System.out.println("TOTAL: " + calculateTotal());
    }
}
