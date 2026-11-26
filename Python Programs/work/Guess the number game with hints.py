# Generate a random number between 1 and 10
import random
secret_number = random.randint(1, 10)
tries = 3  # Limited number of tries

print("Welcome to the Guessing Game!")
print("I'm thinking of a number between 1 and 10.")
print(f"You have {tries} tries to guess it.")

while tries > 0:
    guess = int(input("Enter your guess: "))
    
    if guess == secret_number:
        print(" Correct! You guessed the number.")
        break
    elif guess < secret_number:
        print("Too low.")
    else:
        print("Too high.")
    
    tries -= 1
    print(f"Tries left: {tries}")

if tries == 0:
    print(f"😢 Out of tries! The number was: {secret_number}")
