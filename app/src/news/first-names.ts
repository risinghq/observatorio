/**
 * First names that stories give to people with an age or "identificado como".
 * Names that are also a common word, a surname or a place are left out: Santos,
 * Segundo, Carmen, Santiago.
 */
export const FIRST_NAMES = new Set(
  `
Aaron Aarón Abel Abraham Adriano Adrián Agustín Alan Albert Alberto Alcides
Aldair Aldo Alejandra Alejandro Alex Alexander Alexandra Alexis Alfonso
Alfredo Allison Alonso Amarildo Américo Ana Anderson Andrea Andri André
Andrés Andy Angel Angelo Anghelo Angie Anthony Antoni Antonio Antony Aníbal
Ariana Armando Arnold Aron Arturo Astrid Augusto Axel Beatriz Benito
Benjamín Billy Brandy Brayan Breder Brenda Brian Bruno Bryan Camila Carlos
Celia Cesar Christian Christopher Cindy Claudio Clever Cristhian Cristian
Cristopher César Damián Daniel Daniela Danny Dante Darwin David Demetrio
Denilson Denis Dennis Deysi Deyvis Diana Diego Doris Eber Ebert Eddy Eder
Edgar Edinson Edison Edson Eduardo Edwar Edward Edwin Efraín Elar Eliana
Elisban Elizabeth Elmer Elver Elvis Elías Emerson Emyl Ender Enrique Enyer
Erasmo Eric Erick Erika Ernesto Esteban Eugenio Evelyn Fabián Fabricio
Fabrizio Fanny Farhad Felipe Fernando Flavio Francisco Franco Frank Franklin
Franz Freddy Fredy Félix Gabriel Gabriela Gary Gastón Gean George Geraldine
Gerardo Germán Gerson Gian Giancarlo Giancarlos Gianfranco Giovanni Gisela
Giuseppe Gloria Gonzalo Gregorio Guido Guillermo Gustavo Hans Harold Heber
Henry Hernán Heydi Homero Hugo Humberto Héctor Ingrid Irma Irvin Isaac
Isabel Isaías Ismael Iván Jaime Jair Jairo James Janet Jason Javier Jazmín
Jean Jeferson Jefferson Jeffrey Jeison Jennifer Jeremy Jerson Jesús Jeyson
Jhan Jhin Jhoan Jhoel Jhon Jhonatan Jhonathan Jhonny Jhonsson Jhony Jhordy
Jimmy Joaquín Joel Johan John Johnny Jonathan Jordan Jordano Jordi Jordy
Jorge Jose Joseph Josué José Juan Juana Juanita Julia Julio Julián Karen
Karina Karla Katherine Kelly Kendra Kenjo Kenny Kevin Keysi Kiara Krisman
Larry Laura Leandro Leonardo Leoncio Leonel Leslie Lesly Leydi Lidia Lilian
Lisandro Lisbeth Litzy Lizbeth Lorena Lourdes Lucas Lucio Luigui Luis Luz
Maicol Manuel Marcelo Marco Marcos Mariano Maricielo Mario Marisol Marleni
Marlon Martín Marvin Maryori María Matheus Matías Mauricio Mauro Maycol
Mayra Melissa Michael Michel Michell Micky Miguel Milagros Milser Milton
Mirko Misael Moisés Nadia Nancy Nelly Nelson Nicolás Nilo Nilton Nilver
Norma Néstor Olga Oliver Omar Orlando Oscar Pablo Paola Paolo Patricia Paul
Paulina Paulo Paúl Pedro Percy Peter Piero Pierre Rafael Ramón Raúl Renato
Renzo René Ricardo Richard Rita Robert Roberth Roberto Robin Rodolfo Rodrigo
Rogelio Roger Rolando Ronald Ronaldo Rony Rosa Rosalinda Rosmery Roxana Roy
Rubén Rudy Ruth Samuel Sandro Saulo Saúl Sebastián Sergio Sheyla Shirley
Steven Susy Teresa Tito Tomás Tony Ulises Valeria Verónica Vicente Vilma
Víctor Waldir Walter Waymar Wendy Weymar Wilber Wilder Wilfredo William
Williams Willy Wilmer Wilson Wladimir Xiomara Yair Yeferson Yeison Yenifer
Yohan Yonathan Yordan Yostin Yusmeli Zenaida Zoila Álvaro Ángel Ángelo Ítalo
Óscar
Antauro Beto Brunella Claudia Cristal Deyner Dina Jenss Joxel Juliane Kenneth
Lizeth Magaly Minosska Nadeska Noé Pamela Pascual Pilar Policarpio Ronny
Vladimiro Ángela
`
    .trim()
    .split(/\s+/),
);
