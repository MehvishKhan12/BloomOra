
const bcrypt = require("bcryptjs");
const readline = require("readline");

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

rl.question("Enter your chosen admin password: ", async (password) => {
    if (password.length < 8) {
        console.log("Password must be at least 8 characters.");
    } else {
        const hash = await bcrypt.hash(password, 12);

        console.log("\nYour generated password hash:");
        console.log(hash);
    }

    rl.close();
});
