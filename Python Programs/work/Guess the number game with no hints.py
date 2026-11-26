import random
number = random.randint(1, 10)
tries = 3

print("Guess a number between 1 and 10")
print("You have", tries, "tries")

while tries > 0:
    guess = int(input("Your guess: "))

    if guess < 1 or guess > 10:
          print("Please guess only between 1 and 10")
          continue

    if guess == number:
        print("You guessed it right!")
        break
    else:
         tries -= 1
         print("Wrong! Tries left:", tries)

    if tries == 0:
      print("You lost! The number was", number)

